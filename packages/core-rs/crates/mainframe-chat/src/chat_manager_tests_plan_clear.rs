//! What approving a plan with "Clear context" checks before it ends the session.

use super::*;
use crate::permission_handler::PermissionError;
use mainframe_types::adapter::ControlRequest;

fn clearing(plan: Option<&str>) -> ControlResponse {
    ControlResponse {
        updated_input: plan.map(|plan| [("plan".to_string(), serde_json::json!(plan))].into()),
        ..exit_plan_response("r1", Some(ExecutionMode::Default), Some(true))
    }
}

fn plan_card() -> ControlRequest {
    ControlRequest {
        request_id: "r1".into(),
        tool_name: "ExitPlanMode".into(),
        tool_use_id: "t1".into(),
        input: Default::default(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    }
}

#[tokio::test]
async fn a_plan_without_text_keeps_its_card_and_its_session() {
    for plan in [None, Some(" \n")] {
        let handler = RecordingHandler::arc();
        let deps = FakeDeps::arc();
        *deps.adapters.plan_handler.lock().unwrap() =
            Some(handler.clone() as Arc<dyn PlanModeActionHandler>);
        let mgr = ChatManager::new(deps);
        let session = RecSession::new("s1", false, true);
        seed_active(&mgr, "c1", test_chat("c1"), session.clone());
        let sink = mgr.event_handler.build_sink("c1", None);
        sink.on_permission(plan_card());

        let refused = mgr.respond_to_permission("c1", clearing(plan)).await;

        assert!(
            matches!(refused, Err(PermissionError::NoPlanText)),
            "{plan:?}"
        );
        assert!(mgr.has_pending_permission("c1"));
        assert!(handler.calls.lock().unwrap().is_empty());
        let shown = mgr.shared.messages.lock().unwrap().get("c1").cloned();
        let shown = serde_json::to_string(&shown).unwrap();
        assert!(
            shown.contains(&PermissionError::NoPlanText.to_string()),
            "{shown}"
        );
    }
}
