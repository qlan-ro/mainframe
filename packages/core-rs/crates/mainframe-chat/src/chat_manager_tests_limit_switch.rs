use mainframe_types::segment::{SegmentKind, SegmentLayout, SwitchProviderRequest};

use super::provider_switch::{setup, text_message};
use super::segment_fake::{native, segment};
use super::*;

#[tokio::test]
async fn a_chat_at_its_limit_takes_its_queue_to_the_other_provider() {
    let mut layout = SegmentLayout {
        moved: None,
        segments: vec![segment("s0", 0, "ns_c", SegmentKind::Initial)],
        natives: vec![native("ns_c", "claude", Some("c-1"))],
        handoffs: vec![],
    };
    layout.segments[0].closed_at = None;
    let (_deps, store, mgr) = setup(layout, "claude");
    let mut chat = mgr.get_chat("c1").unwrap();
    chat.stopped_by = Some(mainframe_types::stopped::StoppedBy::Limit {
        resets_at: None,
        waits_for_you: false,
    });
    seed_active(&mgr, "c1", chat, RecSession::new("old", false, true));
    let queued = text_message("q1", ChatMessageType::User, "then the test");
    mgr.record_queued_ref("c1", &queued, "q1".into(), "then the test", None);

    let req = SwitchProviderRequest {
        adapter_id: "codex".into(),
        model: None,
        tuning: None,
    };
    let went_on = mgr.continue_stopped_with("c1", &req).await;
    // The fake has no session to send to, after the switch.
    assert!(
        matches!(went_on, Err(ContinueWithError::Send(_))),
        "{went_on:?}"
    );
    assert_eq!(store.commits.lock().unwrap().len(), 1);
    assert_eq!(mgr.get_queued_for_chat("c1").len(), 1);
}
