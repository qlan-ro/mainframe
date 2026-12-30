use super::*;

fn activity(id: &str, kind: BackgroundWorkKind, description: &str) -> BackgroundActivityTask {
    BackgroundActivityTask {
        id: id.to_string(),
        kind,
        description: description.to_string(),
        started_at: 1000,
        recovered: None,
        workflow_name: None,
        run_id: None,
        server: None,
    }
}

#[test]
fn to_activity_task_picks_fields_and_falls_back_to_command() {
    let mut task = BackgroundTask {
        id: "b-1".to_string(),
        kind: BackgroundWorkKind::Bash,
        tool_name: BackgroundTaskToolName::Bash,
        tool_use_id: "tu-1".to_string(),
        command: "pnpm dev".to_string(),
        description: "dev server".to_string(),
        output_path: Some("/tmp/b-1.output".to_string()),
        started_at: 1000,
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
    };
    let bash = activity("b-1", BackgroundWorkKind::Bash, "dev server");
    assert_eq!(to_activity_task(&task), bash);
    task.description = String::new();
    let fallback = activity("b-1", BackgroundWorkKind::Bash, "pnpm dev");
    assert_eq!(to_activity_task(&task), fallback, "empty description");
    task.recovered = Some(true);
    assert_eq!(to_activity_task(&task).recovered, Some(true));
    task.kind = BackgroundWorkKind::Workflow;
    task.workflow_name = Some("deploy".to_string());
    task.run_id = Some("run_1".to_string());
    let linked = to_activity_task(&task);
    assert_eq!(linked.workflow_name.as_deref(), Some("deploy"));
    assert_eq!(linked.run_id.as_deref(), Some("run_1"));
}

#[test]
fn a_server_is_named_by_the_command_that_still_runs() {
    let mut task: BackgroundTask = serde_json::from_value(serde_json::json!({
        "id": "b-1", "kind": "bash", "toolName": "Bash", "toolUseId": "tu-1", "command": "",
        "description": "Start the preview", "startedAt": 1, "status": "running", "port": 4173
    }))
    .unwrap();
    for (command, shown) in [
        ("pnpm preview", "pnpm preview"),
        ("cd web && pnpm preview > /tmp/p.log 2>&1 &", "pnpm preview"),
        ("pnpm build\npnpm preview", "pnpm preview"),
        ("pnpm preview | tee log", "pnpm preview"),
        ("pnpm preview;", "pnpm preview;"),
    ] {
        task.command = command.into();
        let server = to_activity_task(&task).server.unwrap();
        assert_eq!((server.command.as_str(), server.port), (shown, 4173));
    }
    task.port = None;
    assert_eq!(to_activity_task(&task).server, None);
}

#[test]
fn derive_background_activity_counts_by_kind_and_totals() {
    assert_eq!(derive_background_activity(&[]), None);
    let tasks = vec![
        activity("a-1", BackgroundWorkKind::Agent, "reviewer"),
        activity("a-2", BackgroundWorkKind::Agent, "tester"),
        activity("b-1", BackgroundWorkKind::Bash, "dev server"),
        activity("w-1", BackgroundWorkKind::Workflow, "deploy"),
    ];
    let derived = derive_background_activity(&tasks).unwrap();
    assert_eq!(derived.total, 4);
    let expected = [
        (BackgroundWorkKind::Agent, 2),
        (BackgroundWorkKind::Bash, 1),
        (BackgroundWorkKind::Workflow, 1),
    ];
    assert_eq!(derived.by_kind, expected.into_iter().collect());
    assert_eq!(derived.tasks, tasks);
}
