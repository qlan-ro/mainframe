//! A started chat's report handed to the chat that started it, end to end.

use mainframe_orchestration::ports::TaskStore;
use mainframe_types::orchestration::TaskDelivery;

use super::support::{Handoff, until};

#[tokio::test(flavor = "multi_thread")]
async fn a_started_chat_stays_top_level_and_reports_once_over_the_real_queue() {
    let h = Handoff::parent(false, None).await;
    let args = serde_json::json!({"prompt": "Build it", "adapterId": "claude"});
    let out = h.call(&h.parent, "chat_launch", args).await;
    assert_eq!(out["reportBack"], true);
    let started = out["chatId"].as_str().unwrap().to_owned();
    until(|| h.live().has_sink(&started)).await;
    let report = h.store.awaited(&h.parent).await.unwrap().remove(0);
    let chat = h.ctx.chat.chat_manager.get_chat(&started).unwrap();
    assert!(chat.orchestration.delegation.is_none());
    assert_eq!(chat.parent_chat_id.flatten(), None);

    h.end_turn(&h.parent);
    h.until_idle(&h.parent).await;
    let blocker = || h.ctx.chat.chat_manager.move_blocker(&h.parent).unwrap();
    assert_eq!(blocker(), Some("a started session"));
    h.end_turn(&started);
    until(|| h.result_sends(&report.id) == 1).await;
    h.task_until(&report.id, |t| t.delivery == TaskDelivery::Delivered)
        .await;
    h.announce(&started).await;
    h.announce(&h.parent).await;
    assert_eq!(h.result_sends(&report.id), 1);
    assert!(h.store.awaited(&h.parent).await.unwrap().is_empty());
}
