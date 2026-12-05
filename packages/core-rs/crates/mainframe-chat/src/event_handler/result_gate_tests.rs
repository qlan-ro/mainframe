use super::*;

#[test]
fn terminal_result_resolves_all_queued_gates() {
    let (sink, surface) = sink_with_surface(ProcessState::Working);
    for id in ["first", "second"] {
        sink.on_permission(ControlRequest {
            request_id: id.into(),
            tool_name: "Bash".into(),
            tool_use_id: id.into(),
            input: Default::default(),
            suggestions: Vec::new(),
            decision_reason: None,
            options: None,
        });
    }
    sink.on_result(result(None, None));
    let events = surface.events();
    let ids: Vec<_> = events
        .iter()
        .filter_map(|event| match event {
            ChatSurfaceEvent::GateResolved { request_id, .. } => Some(request_id.as_str()),
            _ => None,
        })
        .collect();
    assert_eq!(ids, ["first", "second"]);
}
