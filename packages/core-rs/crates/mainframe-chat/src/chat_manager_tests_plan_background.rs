use super::*;
use crate::permission_handler::PermissionError;
use mainframe_types::background_task::*;

/// Clearing the context ends the session, and with it whatever runs beside the plan.
#[tokio::test]
async fn a_clear_context_approval_is_refused_while_background_work_runs() {
    let handler = RecordingHandler::arc();
    let deps = FakeDeps::arc();
    *deps.adapters.plan_handler.lock().unwrap() =
        Some(handler.clone() as Arc<dyn PlanModeActionHandler>);
    *deps.emitter.live_tasks.lock().unwrap() = vec![running_agent()];
    let mgr = ChatManager::new(deps);
    seed_active(
        &mgr,
        "c1",
        test_chat("c1"),
        RecSession::new("s1", false, true),
    );

    let clearing = exit_plan_response("r1", Some(ExecutionMode::Default), Some(true));
    let refused = mgr.respond_to_permission("c1", clearing).await;
    assert!(matches!(refused, Err(PermissionError::BackgroundWork(_))));
    assert!(handler.calls.lock().unwrap().is_empty());
    let shown = mgr.shared.messages.lock().unwrap().get("c1").cloned();
    let shown = serde_json::to_string(&shown).unwrap();
    assert!(shown.contains("running background agents"), "{shown}");

    let keeping = exit_plan_response("r1", Some(ExecutionMode::Default), None);
    mgr.respond_to_permission("c1", keeping).await.unwrap();
    assert_eq!(handler.calls.lock().unwrap()[0].0, "on_approve");
}

#[tokio::test]
async fn a_command_from_before_a_restart_does_not_refuse_a_clear_context_approval() {
    let handler = RecordingHandler::arc();
    let deps = FakeDeps::arc();
    *deps.adapters.plan_handler.lock().unwrap() =
        Some(handler.clone() as Arc<dyn PlanModeActionHandler>);
    *deps.emitter.live_tasks.lock().unwrap() = vec![BackgroundTask {
        kind: BackgroundWorkKind::Bash,
        recovered: Some(true),
        ..running_agent()
    }];
    let mgr = Arc::new(ChatManager::new(deps));
    mgr.attach_self();
    let session = RecSession::new("s1", false, true);
    seed_active(&mgr, "c1", test_chat("c1"), session);

    let clearing = exit_plan_response("r1", Some(ExecutionMode::Default), Some(true));
    mgr.respond_to_permission("c1", clearing).await.unwrap();

    let calls = handler.calls.lock().unwrap();
    assert_eq!(calls.len(), 1);
    assert_eq!(calls[0].0, "on_approve_and_clear_context");
}

/// The card of a plan restored after a restart offers the same choice.
#[tokio::test]
async fn a_clear_context_approval_clears_it_without_a_live_session_too() {
    let handler = RecordingHandler::arc();
    let (deps, mgr) = no_session_chat("c1");
    let mgr = Arc::new(mgr);
    mgr.attach_self();
    *deps.adapters.plan_handler.lock().unwrap() =
        Some(handler.clone() as Arc<dyn PlanModeActionHandler>);

    let clearing = exit_plan_response("r1", Some(ExecutionMode::Default), Some(true));
    mgr.respond_to_permission("c1", clearing).await.unwrap();

    let calls = handler.calls.lock().unwrap();
    assert_eq!(calls.len(), 1);
    assert_eq!(calls[0].0, "on_approve_and_clear_context");
}

fn running_agent() -> BackgroundTask {
    BackgroundTask {
        id: "a1".into(),
        kind: BackgroundWorkKind::Agent,
        tool_name: BackgroundTaskToolName::Bash,
        tool_use_id: "use-a1".into(),
        command: String::new(),
        description: "Researching".into(),
        output_path: None,
        started_at: 1,
        ended_at: None,
        status: BackgroundTaskStatus::Running,
        last_output_line: None,
        summary: None,
        usage: None,
        recovered: None,
        foreground: false,
        workflow_name: None,
        run_id: None,
        port: None,
    }
}
