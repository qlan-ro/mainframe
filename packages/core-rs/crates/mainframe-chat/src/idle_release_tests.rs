use super::*;
use crate::test_support::{FakeSession, test_chat};
use crate::types::ActiveChat;
use std::sync::Mutex;

const MINUTE: i64 = 60_000;

#[derive(Default)]
struct FakeReleaser {
    viewed: Mutex<bool>,
    calls: Mutex<Vec<(String, i64)>>,
}

impl DisplayReleaser for FakeReleaser {
    fn release_after_ms(&self) -> BoxFuture<'_, Option<i64>> {
        Box::pin(async { Some(10 * MINUTE) })
    }
    fn holds_display(&self, _chat_id: &str) -> bool {
        true
    }
    fn is_viewed(&self, _chat_id: &str) -> bool {
        *self.viewed.lock().unwrap()
    }
    fn release<'a>(&'a self, chat_id: &'a str, idle_before: i64) -> BoxFuture<'a, ()> {
        let call = (chat_id.to_string(), idle_before);
        self.calls.lock().unwrap().push(call);
        Box::pin(async {})
    }
}

#[tokio::test]
async fn a_viewed_chat_is_kept_and_waits_the_whole_idle_time_after_it_is_left() {
    let mut active = ActiveChat::new(test_chat("c1"), None);
    active.last_used_at = 0;
    let reg: Registry = Arc::new(dashmap::DashMap::new());
    reg.insert("c1".into(), Arc::new(Mutex::new(active)));
    let releaser = FakeReleaser::default();
    let seen = SeenViewed::default();

    for (viewed, minute, released) in [
        (true, 60, vec![]),
        (false, 69, vec![]),
        (false, 71, vec![("c1".to_string(), 61 * MINUTE)]),
    ] {
        *releaser.viewed.lock().unwrap() = viewed;
        let now: NowFn = Arc::new(move || minute * MINUTE);
        release_registry(&reg, &releaser, &seen, &now).await;
        assert_eq!(*releaser.calls.lock().unwrap(), released, "minute {minute}");
    }
}

#[test]
fn use_of_the_cell_counts_even_with_a_spawned_session() {
    for (activity, idle_since) in [(Some(1), Some(60)), (None, None)] {
        let session: Arc<dyn AdapterSession> = FakeSession::with_activity(true, activity);
        assert_eq!(
            release_idle_since(Some(&session), 60),
            idle_since,
            "session activity {activity:?}"
        );
    }
}
