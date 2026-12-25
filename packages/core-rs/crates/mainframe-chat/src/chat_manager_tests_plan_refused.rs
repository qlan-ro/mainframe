use super::*;
use crate::permission_handler::PermissionError;
use mainframe_adapter_api::test_support::FakeSession;

/// A session that can't take the approved mode must not hear the approval first.
#[tokio::test]
async fn a_plan_approved_into_a_refused_mode_stays_open_to_another_answer() {
    let handler = RecordingHandler::arc();
    let deps = FakeDeps::arc();
    *deps.adapters.plan_handler.lock().unwrap() =
        Some(handler.clone() as Arc<dyn PlanModeActionHandler>);
    let mgr = ChatManager::new(deps.clone());
    let heard = Arc::new(AtomicUsize::new(0));
    let session = FakeSession {
        refused_mode: Some((ExecutionMode::Yolo, "Update the agent.")),
        on_respond_to_permission: Some(Arc::new({
            let heard = heard.clone();
            move || {
                heard.fetch_add(1, Ordering::SeqCst);
            }
        })),
        ..FakeSession::spawned()
    };
    seed_active(&mgr, "c1", test_chat("c1"), Arc::new(session));
    let gate = serde_json::from_value(serde_json::json!({
        "requestId": "r1", "toolName": "ExitPlanMode", "toolUseId": "t1",
        "input": {}, "suggestions": []
    }))
    .unwrap();
    {
        let mut gates = mgr.shared.permissions.lock().unwrap();
        gates.enqueue("c1", gate);
        gates.mark_raised("c1", "r1");
    }

    let refused = exit_plan_response("r1", Some(ExecutionMode::Yolo), None);
    let refused = mgr.respond_to_permission("c1", refused).await;

    assert!(matches!(refused, Err(PermissionError::ModeRefused(_))));
    assert_eq!(heard.load(Ordering::SeqCst), 0);
    assert!(mgr.has_pending_permission("c1"));
    assert!(deps.store.updates.lock().unwrap().is_empty());
    let shown = mgr.shared.messages.lock().unwrap().get("c1").cloned();
    let shown = serde_json::to_string(&shown).unwrap();
    assert!(shown.contains("Update the agent."), "{shown}");

    let accepted = exit_plan_response("r1", Some(ExecutionMode::Default), None);
    mgr.respond_to_permission("c1", accepted).await.unwrap();
    assert!(!mgr.has_pending_permission("c1"));
    assert_eq!(handler.calls.lock().unwrap().len(), 1);
}
