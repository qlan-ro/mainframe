use super::*;

fn completion_recorder() -> (
    BroadcastFn,
    Arc<StdMutex<Vec<DaemonEvent>>>,
    tokio::sync::mpsc::UnboundedReceiver<()>,
) {
    let (record, events) = recorder();
    let (done, receiver) = tokio::sync::mpsc::unbounded_channel();
    let broadcast: BroadcastFn = Arc::new(move |event| {
        let stopped = matches!(
            &event,
            DaemonEvent::LaunchStatus {
                status: LaunchProcessStatus::Stopped,
                ..
            }
        );
        record(event);
        if stopped {
            let _ = done.send(()); // The test may already have finished.
        }
    });
    (broadcast, events, receiver)
}

async fn completed(receiver: &mut tokio::sync::mpsc::UnboundedReceiver<()>) {
    tokio::time::timeout(Duration::from_secs(10), receiver.recv())
        .await
        .expect("process exits after its output drains")
        .expect("completion event");
}

fn effective_paths(events: &[DaemonEvent], status: bool) -> Vec<&str> {
    events
        .iter()
        .filter_map(|e| match e {
            DaemonEvent::LaunchStatus { effective_path, .. } if status => {
                Some(effective_path.as_str())
            }
            DaemonEvent::LaunchOutput { effective_path, .. } if !status => {
                Some(effective_path.as_str())
            }
            _ => None,
        })
        .collect()
}

#[tokio::test]
async fn output_is_replayed_and_reset_and_events_carry_the_effective_path() {
    let (broadcast, events, mut done) = completion_recorder();
    let manager = manager(broadcast);
    let mut config = cfg("echo-once", "printf \"first-run $MY_VAR\\n\"", None);
    config.env = Some([("MY_VAR".to_string(), "hello-from-env".to_string())].into());
    manager.start(&config).await.unwrap();
    completed(&mut done).await;
    let first = manager.get_output_buffer("echo-once");
    assert!(
        first
            .iter()
            .any(|e| e.data.contains("first-run hello-from-env")),
        "{first:?}"
    );
    for (kind, status) in [("status", true), ("output", false)] {
        let events = events.lock().unwrap();
        let paths = effective_paths(&events, status);
        assert!(!paths.is_empty(), "{kind} events");
        assert!(paths.iter().all(|p| *p == "/tmp"), "{kind}: {paths:?}");
    }

    manager
        .start(&cfg("echo-once", "printf 'second-run\\n'", None))
        .await
        .unwrap();
    completed(&mut done).await;
    let buffer = manager.get_output_buffer("echo-once");
    assert!(buffer.iter().any(|e| e.data.contains("second-run")));
    assert!(!buffer.iter().any(|e| e.data.contains("first-run")));
}

#[tokio::test]
async fn a_program_that_cannot_start_says_why_in_its_output_before_it_fails() {
    let folder = tempfile::tempdir().unwrap();
    let here = folder.path().to_string_lossy().into_owned();
    std::fs::write(folder.path().join("notes.txt"), "hello").unwrap();
    let gone = format!("{here}/gone");
    for (case, project, executable, reason) in [
        (
            "missing command",
            &here,
            "no-such-command",
            "The command \"no-such-command\" wasn't found.".to_string(),
        ),
        (
            "missing folder",
            &gone,
            "sh",
            format!("The folder \"{gone}\" doesn't exist."),
        ),
        (
            "not a program",
            &here,
            "./notes.txt",
            "\"./notes.txt\" isn't allowed to run. Check that it is executable.".to_string(),
        ),
    ] {
        let (broadcast, events) = recorder();
        let manager = LaunchManager::new("proj-1", project, broadcast, None, None, None);
        let started = manager.start(&launch_cfg("web", executable, &[])).await;
        assert!(started.is_err(), "{case}");
        let line = format!("{reason}\n");
        assert_eq!(
            manager.get_output_buffer("web"),
            [LaunchOutputEntry {
                stream: LaunchStream::Stderr,
                data: line.clone()
            }],
            "{case}"
        );
        assert_eq!(
            output_events(&events),
            [("web".to_string(), line)],
            "{case}"
        );
        assert!(
            matches!(
                events.lock().unwrap().last(),
                Some(DaemonEvent::LaunchStatus {
                    status: LaunchProcessStatus::Failed,
                    ..
                })
            ),
            "{case}"
        );
    }
}
