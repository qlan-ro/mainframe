//! `chat_interrupt` over the MCP service, `DaemonOrchestrationPort` and the
//! real `ChatManager`: what the call reports is what the Stop did.

use std::sync::atomic::Ordering;

use mainframe_types::events::DaemonEvent;
use serde_json::json;

use super::support::Handoff;

/// A Stop the provider refuses fails the call, is reported on the chat and
/// leaves the turn running; a retry stops it.
#[tokio::test(flavor = "multi_thread")]
async fn a_refused_interrupt_fails_the_call_and_a_retry_stops_the_turn() {
    let (h, task) = Handoff::start(false).await;
    let child = task.child_chat_id.as_str();
    let chats = &h.ctx.chat.chat_manager;
    let mut events = h.ctx.core.broadcast.subscribe();
    h.live().refuse_interrupt.store(true, Ordering::SeqCst);

    let refused = h
        .reply(&h.parent, "chat_interrupt", json!({ "chatId": child }))
        .await;
    assert_eq!(refused["isError"], true, "{refused}");
    let reported = std::iter::from_fn(|| events.try_recv().ok())
        .any(|event| matches!(event, DaemonEvent::Error { chat_id: Some(id), .. } if id == child));
    assert!(reported, "the refused Stop is reported on the chat");
    assert!(chats.is_chat_working(child));

    h.live().refuse_interrupt.store(false, Ordering::SeqCst);
    let stopped = h
        .call(&h.parent, "chat_interrupt", json!({ "chatId": child }))
        .await;
    assert_eq!(stopped["interrupted"], true, "{stopped}");
}
