use mainframe_types::segment::{SegmentKind, SegmentLayout, SwitchProviderRequest};

use super::provider_switch::{setup, text_message};
use super::segment_fake::{FakeStore, native, segment};
use super::*;
use mainframe_types::stopped::StoppedBy;

fn at_its_limit() -> (Arc<FakeStore>, ChatManager) {
    let mut layout = SegmentLayout {
        moved: None,
        segments: vec![segment("s0", 0, "ns_c", SegmentKind::Initial)],
        natives: vec![native("ns_c", "claude", Some("c-1"))],
        handoffs: vec![],
    };
    layout.segments[0].closed_at = None;
    let (_deps, store, mgr) = setup(layout, "claude");
    let mut chat = mgr.get_chat("c1").unwrap();
    chat.stopped_by = Some(StoppedBy::Limit {
        resets_at: Some(i64::MAX),
        waits_for_you: false,
    });
    seed_active(&mgr, "c1", chat, RecSession::new("old", false, true));
    (store, mgr)
}

fn to_codex() -> SwitchProviderRequest {
    SwitchProviderRequest {
        adapter_id: "codex".into(),
        model: None,
        tuning: None,
        end_scheduled: false,
    }
}

#[tokio::test]
async fn a_chat_at_its_limit_takes_its_queue_to_the_other_provider() {
    let (store, mgr) = at_its_limit();
    let queued = text_message("q1", ChatMessageType::User, "then the test");
    mgr.record_queued_ref("c1", &queued, "q1".into(), "then the test", None);

    let went_on = mgr.continue_stopped_with("c1", &to_codex()).await;
    // The fake has no session to send to, after the switch.
    assert!(
        matches!(went_on, Err(ContinueWithError::Send(_))),
        "{went_on:?}"
    );
    assert_eq!(store.commits.lock().unwrap().len(), 1);
    assert_eq!(mgr.get_queued_for_chat("c1").len(), 1);
    // It can still be asked again, but nothing goes on at the old provider's reset.
    let waits = StoppedBy::Limit {
        resets_at: None,
        waits_for_you: true,
    };
    assert_eq!(mgr.get_chat("c1").unwrap().stopped_by, Some(waits));
}

#[tokio::test]
async fn another_provider_does_not_wait_for_the_first_one_s_reset() {
    let (_, mgr) = at_its_limit();
    let chat = mgr.switch_provider("c1", &to_codex()).await.unwrap();
    assert_eq!(chat.stopped_by, None);
    let stored = mgr.shared.deps.chats_get("c1").unwrap().unwrap();
    assert_eq!(stored.stopped_by, None);
}
