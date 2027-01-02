use super::*;
use tokio::sync::mpsc;

fn touch(path: &Path) {
    std::fs::write(path, b"x").unwrap();
}

async fn wait_for_event(rx: &mut mpsc::UnboundedReceiver<DaemonEvent>) -> Option<DaemonEvent> {
    tokio::time::timeout(Duration::from_secs(10), rx.recv())
        .await
        .ok()
        .flatten()
}

/// A parent-directory watch emits `file:changed` for a modify and stays armed
/// across repeated atomic rename-overs, without disturbing ref-counting.
#[tokio::test]
async fn emits_on_modify_and_atomic_rename_and_tears_down_after_last_subscriber() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("watched.txt");
    std::fs::write(&file, b"initial").unwrap();
    let (tx, mut rx) = mpsc::unbounded_channel::<DaemonEvent>();
    let svc = FileWatcherService::new(move |ev| {
        let _ = tx.send(ev);
    });
    let path = file.to_str().unwrap().to_string();
    svc.subscribe(&path, &path);
    svc.subscribe(&path, &path);

    let edits: [(&str, &dyn Fn()); 3] = [
        ("modify", &|| std::fs::write(&file, b"changed").unwrap()),
        ("first rename", &|| {
            std::fs::write(dir.path().join("tmp1"), b"replaced").unwrap();
            std::fs::rename(dir.path().join("tmp1"), &file).unwrap();
        }),
        ("second rename", &|| {
            std::fs::write(dir.path().join("tmp2"), b"again").unwrap();
            std::fs::rename(dir.path().join("tmp2"), &file).unwrap();
        }),
    ];
    for (name, edit) in edits {
        while rx.try_recv().is_ok() {}
        edit();
        match wait_for_event(&mut rx).await {
            Some(DaemonEvent::FileChanged { path: p }) => assert_eq!(p, path, "{name}"),
            other => panic!("expected file:changed after {name}, got {other:?}"),
        }
    }

    svc.unsubscribe(&path);
    assert!(
        svc.is_watching(&path),
        "still watching while a subscriber remains"
    );
    svc.unsubscribe(&path);
    assert!(
        !svc.is_watching(&path),
        "torn down after the last subscriber leaves"
    );
    svc.unsubscribe(&path);
}

#[tokio::test]
#[cfg(target_os = "linux")]
async fn reading_a_watched_file_does_not_broadcast_file_changed() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("watched.txt");
    touch(&file);

    let (tx, mut rx) = mpsc::unbounded_channel();
    let svc = FileWatcherService::new(move |event| {
        let _ = tx.send(event);
    });
    let path = file.to_str().unwrap();
    svc.subscribe(path, path);

    assert_eq!(std::fs::read(&file).unwrap(), b"x");
    assert!(
        tokio::time::timeout(Duration::from_secs(1), rx.recv())
            .await
            .is_err(),
        "reading the watched file should produce no event"
    );

    std::fs::write(&file, b"changed").unwrap();
    assert!(matches!(
        wait_for_event(&mut rx).await,
        Some(DaemonEvent::FileChanged { path: changed }) if changed == path
    ));
}

/// Subscribers racing on one path must each hold a reference: the watcher
/// survives until every one of them has left.
#[test]
fn concurrent_subscribes_to_one_path_each_hold_a_reference() {
    const SUBSCRIBERS: usize = 8;
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("shared.txt");
    touch(&file);
    let path = file.to_str().unwrap();
    let svc = FileWatcherService::new(|_| {});
    let barrier = std::sync::Barrier::new(SUBSCRIBERS);

    std::thread::scope(|scope| {
        for _ in 0..SUBSCRIBERS {
            scope.spawn(|| {
                barrier.wait();
                svc.subscribe(path, path);
            });
        }
    });

    for _ in 1..SUBSCRIBERS {
        svc.unsubscribe(path);
    }
    assert!(svc.is_watching(path), "one subscriber is still attached");
    svc.unsubscribe(path);
    assert!(!svc.is_watching(path));
}

/// Tearing a watch down while its file keeps changing must not hang: the
/// watcher is dropped with the map lock released. Detached named threads let
/// a regression fail on the deadline instead of hanging the test run.
#[test]
fn unsubscribing_while_the_file_changes_does_not_hang() {
    use std::sync::atomic::{AtomicBool, Ordering};
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("busy.txt");
    touch(&file);
    let path = file.to_str().unwrap().to_string();
    let svc = Arc::new(FileWatcherService::new(|_| {}));
    let stop = Arc::new(AtomicBool::new(false));

    let writer = {
        let stop = Arc::clone(&stop);
        std::thread::Builder::new()
            .name("watch-test-writer".into())
            .spawn(move || {
                let mut n = 0u64;
                while !stop.load(Ordering::Relaxed) {
                    n += 1;
                    std::fs::write(&file, n.to_string()).unwrap();
                }
            })
            .unwrap()
    };
    let (done_tx, done_rx) = std::sync::mpsc::channel();
    std::thread::Builder::new()
        .name("watch-test-churn".into())
        .spawn(move || {
            for _ in 0..200 {
                svc.subscribe(&path, &path);
                std::thread::sleep(Duration::from_millis(2));
                svc.unsubscribe(&path);
            }
            let _ = done_tx.send(());
        })
        .unwrap();

    let finished = done_rx.recv_timeout(Duration::from_secs(30));
    stop.store(true, Ordering::Relaxed);
    writer.join().unwrap();
    assert!(finished.is_ok(), "subscribe/unsubscribe hung");
}

/// A debounce timer already past its sleep when a newer event or the last
/// unsubscribe replaced it must not emit: only the current timer does.
#[tokio::test(start_paused = true)]
async fn a_replaced_debounce_timer_does_not_emit() {
    let (tx, mut rx) = mpsc::unbounded_channel::<DaemonEvent>();
    let svc = FileWatcherService::new(move |event| {
        let _ = tx.send(event);
    });
    let idle =
        RecommendedWatcher::new(|_: notify::Result<notify::Event>| {}, Config::default()).unwrap();
    let entry = WatchEntry {
        _watcher: Some(idle),
        monitor: None,
        stamp: Err(std::io::ErrorKind::NotFound),
        ref_count: 1,
        debounce: None,
    };
    svc.lock().insert("/watched".to_string(), entry);
    schedule_emit(&svc.watchers, "/watched", &svc.broadcast, svc.rt.as_ref());
    tokio::task::yield_now().await;
    let newer = tokio::spawn(std::future::pending::<()>());
    let newer_abort = newer.abort_handle();
    svc.lock().get_mut("/watched").unwrap().debounce = Some(newer);

    tokio::time::advance(Duration::from_millis(DEBOUNCE_MS * 2)).await;
    for _ in 0..10 {
        tokio::task::yield_now().await;
    }
    assert!(rx.try_recv().is_err(), "the replaced timer emitted");
    assert!(
        svc.lock()["/watched"].debounce.is_some(),
        "the newer timer was dropped"
    );
    newer_abort.abort();
}

#[tokio::test]
async fn editor_disk_follows_parent_move_and_return() {
    let dir = tempfile::tempdir().unwrap();
    let parent = dir.path().join("src");
    let file = parent.join("code");
    std::fs::create_dir(&parent).unwrap();
    touch(&file);
    let path = file.to_str().unwrap();
    let (tx, mut rx) = mpsc::unbounded_channel();
    let svc = FileWatcherService::new(move |event| {
        let _ = tx.send(event);
    });
    assert!(svc.subscribe(path, path));
    std::fs::rename(&parent, dir.path().join("old")).unwrap();
    assert!(wait_for_event(&mut rx).await.is_some(), "move");
    std::fs::create_dir(&parent).unwrap();
    touch(&file);
    assert!(wait_for_event(&mut rx).await.is_some(), "return");
    std::fs::write(&file, "changed").unwrap();
    assert!(wait_for_event(&mut rx).await.is_some(), "edit");
}

#[tokio::test]
async fn editor_disk_follows_case_only_rename_on_insensitive_volumes() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("Code");
    let lower = dir.path().join("code");
    touch(&file);
    if !lower.exists() {
        return;
    }
    let path = file.to_str().unwrap();
    let (tx, mut rx) = mpsc::unbounded_channel();
    let svc = FileWatcherService::new(move |event| {
        let _ = tx.send(event);
    });
    assert!(svc.subscribe(path, path));
    std::fs::rename(&file, &lower).unwrap();
    assert!(wait_for_event(&mut rx).await.is_some(), "rename");
    std::fs::write(&lower, "changed").unwrap();
    assert!(wait_for_event(&mut rx).await.is_some());
}
