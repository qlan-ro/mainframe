use super::*;
use crate::test_support::{FakeSession, test_chat};

#[derive(Default)]
struct RecordingOffloader(Mutex<Vec<String>>);

impl IdleOffloader for RecordingOffloader {
    fn offload<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, ()> {
        self.0.lock().unwrap().push(chat_id.to_string());
        Box::pin(async {})
    }
}

#[tokio::test]
async fn a_scan_offloads_every_chat_idle_past_the_threshold_and_no_other() {
    const NOW: i64 = 100_000_000;
    const OLD: i64 = NOW - IDLE_THRESHOLD_MS - 1;
    let reg: Registry = Arc::new(DashMap::new());
    let spawned = |activity| Some(FakeSession::with_activity(true, activity));
    let dead = || Some(FakeSession::with_activity(false, Some(OLD)));
    for (id, session, last_used_at) in [
        ("idle: a live session quiet since", spawned(Some(OLD)), NOW),
        ("idle: never sent", None, OLD),
        ("idle: a dead handle", dead(), OLD),
        ("kept: at the threshold", None, OLD + 1),
        ("kept: a live session at work", spawned(Some(NOW)), OLD),
        ("kept: no activity tracking", spawned(None), OLD),
        ("kept: an agent's, no activity tracking", spawned(None), OLD),
        ("kept: just used, no session", None, NOW),
        ("kept: just used, a dead handle", dead(), NOW),
    ] {
        let session = session.map(|s| s as Arc<dyn AdapterSession>);
        let mut chat = test_chat(id);
        let by_agent = id.contains("an agent's");
        chat.orchestration.created_by_chat_id = by_agent.then(|| "lead".into());
        let mut active = ActiveChat::new(chat, session);
        active.last_used_at = last_used_at;
        reg.insert(id.to_string(), Arc::new(Mutex::new(active)));
    }
    let offloader = Arc::new(RecordingOffloader::default());

    IdleSessionScanner::with_config(
        reg,
        offloader.clone(),
        IDLE_THRESHOLD_MS,
        IDLE_SCAN_INTERVAL_MS,
        Arc::new(|| NOW),
    )
    .scan()
    .await;

    let mut offloaded = offloader.0.lock().unwrap().clone();
    offloaded.sort();
    assert_eq!(
        offloaded,
        [
            "idle: a dead handle",
            "idle: a live session quiet since",
            "idle: never sent",
        ]
    );
}
