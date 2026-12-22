use super::*;
use std::sync::mpsc;
use std::time::Duration;

fn observed(event: &DaemonEvent) -> i64 {
    match event {
        DaemonEvent::ProviderQuotaUpdated { quota, .. } => quota.observed_at,
        other => panic!("expected a quota event, got {other:?}"),
    }
}

/// While the first ingest is still emitting, a second one for the same account
/// commits a newer blob. The event emitted last must be the state kept, or the
/// UI and the persisted copy settle on the older blob.
#[test]
fn the_last_blob_emitted_is_the_blob_kept() {
    let events = Arc::new(StdMutex::new(Vec::new()));
    let (second_done_tx, second_done_rx) = mpsc::channel::<()>();
    let second_done = StdMutex::new(second_done_rx);
    let emitted = Arc::clone(&events);
    let manager = QuotaManager::new(QuotaManagerDeps {
        settings: Arc::new(MemorySettings::default()),
        emit_event: Box::new(move |event| {
            let observed_at = observed(&event);
            if observed_at == NOW {
                // Times out when the first ingest holds the state lock through its emit.
                let _ = second_done
                    .lock()
                    .unwrap()
                    .recv_timeout(Duration::from_millis(300));
            }
            emitted.lock().unwrap().push(observed_at);
        }),
        now: Some(Box::new(|| NOW)),
    });

    std::thread::scope(|scope| {
        scope.spawn(|| {
            let first = quota(Some(10.0), None, Some("uuid-1"));
            manager.ingest("claude", first, IngestMode::Pull);
        });
        while manager.get("claude").is_none() {
            std::thread::yield_now();
        }
        let mut newer = quota(Some(20.0), None, Some("uuid-1"));
        newer.observed_at = NOW + 1;
        manager.ingest("claude", newer, IngestMode::Pull);
        let _ = second_done_tx.send(()); // expected: the first emit may have stopped waiting
    });

    let kept = manager.get("claude").unwrap().observed_at;
    assert_eq!(events.lock().unwrap().last().copied(), Some(kept));
}
