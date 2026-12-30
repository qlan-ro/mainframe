use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc;

use super::*;

fn key(name: &str) -> Key {
    (name.to_string(), ListFilesOptions::default())
}

#[tokio::test(start_paused = true)]
async fn a_change_shows_up_once_the_listing_is_too_old() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().to_str().unwrap();
    let opts = ListFilesOptions::default();
    let list = async || {
        let files = super::super::list_files_with_ripgrep(path, &opts).await;
        let mut files = files.to_vec();
        files.sort();
        files
    };
    std::fs::write(dir.path().join("old.txt"), "").unwrap();
    assert_eq!(list().await, ["old.txt"]);
    std::fs::write(dir.path().join("new.txt"), "").unwrap();
    assert_eq!(list().await, ["old.txt"]);
    tokio::time::advance(MAX_AGE).await;
    assert_eq!(list().await, ["new.txt", "old.txt"]);
}

#[tokio::test(start_paused = true)]
async fn a_search_given_up_leaves_its_walk_to_the_next() {
    static WALKS: AtomicUsize = AtomicUsize::new(0);
    let (finish, finished) = mpsc::channel::<()>();
    let abandoned = shared(key("given up"), move || {
        WALKS.fetch_add(1, Ordering::SeqCst);
        finished.recv().unwrap();
        vec!["found.txt".to_string()]
    });
    assert!(abandoned.now_or_never().is_none());
    let next = shared(key("given up"), || {
        WALKS.fetch_add(1, Ordering::SeqCst);
        Vec::new()
    });
    finish.send(()).unwrap();
    assert_eq!(*next.await, ["found.txt"]);
    assert_eq!(WALKS.load(Ordering::SeqCst), 1);
}

#[tokio::test(start_paused = true)]
async fn a_stuck_walk_is_neither_kept_nor_waited_for_past_its_age() {
    let (finish, finished) = mpsc::channel::<()>();
    let stuck = shared(key("stuck"), move || {
        let _ = finished.recv();
        Vec::new()
    });
    assert!(stuck.now_or_never().is_none());
    tokio::task::yield_now().await;
    tokio::time::advance(MAX_AGE).await;
    tokio::task::yield_now().await;
    assert!(!LISTINGS.lock_recover().contains_key(&key("stuck")));
    let next = shared(key("stuck"), || vec!["found.txt".to_string()]);
    assert_eq!(*next.await, ["found.txt"]);
    drop(finish);
}
