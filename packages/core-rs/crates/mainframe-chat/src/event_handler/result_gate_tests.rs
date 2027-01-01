use super::*;
use mainframe_types::background_task::*;

fn request(id: &str) -> ControlRequest {
    ControlRequest {
        request_id: id.into(),
        tool_name: "Bash".into(),
        tool_use_id: id.into(),
        input: Default::default(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    }
}

fn resolved(surface: &RecordingSurface) -> Vec<String> {
    let events = surface.events().into_iter();
    events
        .filter_map(|event| match event {
            ChatSurfaceEvent::GateResolved { request_id, .. } => Some(request_id),
            _ => None,
        })
        .collect()
}

#[test]
fn terminal_result_resolves_all_queued_gates() {
    let (sink, surface) = sink_with_surface(ProcessState::Working);
    for id in ["first", "second"] {
        sink.on_permission(request(id));
    }
    sink.on_result(result(None, None));
    assert_eq!(resolved(&surface), ["first", "second"]);
}

#[test]
fn a_workflow_agent_s_request_outlives_the_turn_that_started_the_workflow() {
    let (h, surface) = harness_with_surface(ProcessState::Working);
    *h.deps.emitter.live_tasks.lock_recover() = vec![running_workflow()];
    let call = serde_json::from_value(serde_json::json!({"id":"m1","chatId":"chat-surface",
        "type":"assistant","timestamp":"2026-10-02T00:00:00Z","content":[
            {"type":"tool_use","id":"turn-call","name":"Bash","input":{}}]}))
    .unwrap();
    let mut messages = h.shared.messages.lock_recover();
    messages.append("chat-surface", call);
    drop(messages);
    let sink = h.sink("chat-surface");
    for id in ["turn-call", "agent-call"] {
        sink.on_permission(request(id));
    }

    sink.on_result(result(None, None));

    assert_eq!(resolved(&surface), ["turn-call"]);
    let pending = h.shared.permissions.lock_recover().pending("chat-surface");
    assert_eq!(pending, [request("agent-call")]);
}

#[test]
fn an_agent_s_request_outlives_the_turn_when_the_adapter_names_the_agent() {
    let (h, surface) = harness_with_surface(ProcessState::Working);
    let sink = h.sink("chat-surface");
    sink.on_permission(request("own"));
    sink.on_background_permission(request("theirs"), "agent");

    sink.on_result(result(None, None));

    assert_eq!(resolved(&surface), ["own"]);
    let pending = h.shared.permissions.lock_recover().pending("chat-surface");
    assert_eq!(pending, [request("theirs")]);
}

fn running_workflow() -> BackgroundTask {
    BackgroundTask {
        id: "w1".into(),
        kind: BackgroundWorkKind::Workflow,
        tool_name: BackgroundTaskToolName::Bash,
        tool_use_id: "workflow-call".into(),
        command: String::new(),
        description: "Reviewing".into(),
        output_path: None,
        started_at: 1,
        ended_at: None,
        status: BackgroundTaskStatus::Running,
        last_output_line: None,
        summary: None,
        usage: None,
        recovered: None,
        foreground: false,
        workflow_name: Some("review".into()),
        run_id: None,
        port: None,
    }
}
