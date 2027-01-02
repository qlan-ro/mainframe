use super::*;
use crate::push::expo_stub::{Received, expo_recorder};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

struct Desk {
    service: Arc<PushService>,
    received: Received,
}

impl Desk {
    async fn active() -> Self {
        let (url, received) = expo_recorder().await;
        let service = Arc::new(PushService::with_url(url));
        service.register_device("phone", "ExponentPushToken[a]");
        service.set_desktop_active("mac", true);
        Self { service, received }
    }

    async fn end(&self, name: &str, failed: bool, unread: Arc<AtomicBool>) {
        let session = EndedSession {
            chat_id: name.into(),
            name: name.into(),
            failed,
        };
        let message = PushMessage {
            title: name.into(),
            body: "what came out".into(),
            data: serde_json::json!({ "chatId": name }),
            priority: PushPriority::Default,
        };
        let still_unread = Box::new(move || unread.load(Ordering::Relaxed));
        self.service
            .send_ended(message, session, still_unread)
            .await;
    }

    /// The next notice's title and body, once the person has left.
    async fn leave(&mut self) -> (String, String) {
        self.service.set_desktop_active("mac", false);
        let next = self.received.recv().await.unwrap();
        let text = |key: &str| next[key].as_str().unwrap().to_owned();
        (text("title"), text("body"))
    }
}

fn unread(is: bool) -> Arc<AtomicBool> {
    Arc::new(AtomicBool::new(is))
}

#[tokio::test(start_paused = true)]
async fn sessions_that_ended_before_the_desktop_went_idle_share_one_notice() {
    let mut desk = Desk::active().await;
    desk.end("Old failure", true, unread(true)).await;
    for _ in 0..45 {
        tokio::task::yield_now().await;
        tokio::time::advance(std::time::Duration::from_secs(4 * 60)).await;
        desk.service.set_desktop_active("mac", true);
    }
    tokio::time::resume();
    let read_later = unread(true);
    desk.end("Quota refresh", false, unread(true)).await;
    desk.end("Read on the Mac", false, read_later.clone()).await;
    desk.end("Fix the checkout test", true, unread(true)).await;
    read_later.store(false, Ordering::Relaxed);

    let (title, body) = desk.leave().await;

    assert_eq!(title, "1 session failed, 1 finished");
    assert_eq!(
        body,
        "Failed: Fix the checkout test\nFinished: Quota refresh"
    );
    assert!(
        desk.received.try_recv().is_err(),
        "one notice, not one per session"
    );
}

#[tokio::test]
async fn a_session_that_ended_alone_keeps_its_own_notice() {
    let mut desk = Desk::active().await;
    desk.end("Quota refresh", true, unread(true)).await;
    desk.end("Quota refresh", false, unread(true)).await;
    let expected = ("Quota refresh".to_owned(), "what came out".to_owned());
    assert_eq!(desk.leave().await, expected);
}
