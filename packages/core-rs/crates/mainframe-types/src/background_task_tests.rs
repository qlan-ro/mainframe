use super::*;

fn make_task() -> BackgroundTask {
    BackgroundTask {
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
        workflow_name: None,
        run_id: None,
    }
}

#[test]
fn to_activity_task_picks_fields() {
    assert_eq!(
        to_activity_task(&make_task()),
        BackgroundActivityTask {
            id: "b-1".to_string(),
            kind: BackgroundWorkKind::Bash,
            description: "dev server".to_string(),
            started_at: 1000,
            workflow_name: None,
            run_id: None,
        }
    );
}

#[test]
fn to_activity_task_falls_back_to_command() {
    let mut task = make_task();
    task.description = String::new();
    assert_eq!(
        to_activity_task(&task),
        BackgroundActivityTask {
            id: "b-1".to_string(),
            kind: BackgroundWorkKind::Bash,
            description: "pnpm dev".to_string(),
            started_at: 1000,
            workflow_name: None,
            run_id: None,
        }
    );
}

#[test]
fn to_activity_task_carries_workflow_link_through() {
    let mut task = make_task();
    task.kind = BackgroundWorkKind::Workflow;
    task.workflow_name = Some("deploy".to_string());
    task.run_id = Some("run_1".to_string());
    let activity = to_activity_task(&task);
    assert_eq!(activity.workflow_name, Some("deploy".to_string()));
    assert_eq!(activity.run_id, Some("run_1".to_string()));
}

#[test]
fn derive_background_activity_empty_is_none() {
    assert_eq!(derive_background_activity(&[]), None);
}

#[test]
fn derive_background_activity_counts_by_kind_and_totals() {
    let mk = |id: &str, kind: BackgroundWorkKind, description: &str| BackgroundActivityTask {
        id: id.to_string(),
        kind,
        description: description.to_string(),
        started_at: 1000,
        workflow_name: None,
        run_id: None,
    };
    let tasks = vec![
        mk("a-1", BackgroundWorkKind::Agent, "reviewer"),
        mk("a-2", BackgroundWorkKind::Agent, "tester"),
        mk("b-1", BackgroundWorkKind::Bash, "dev server"),
        mk("w-1", BackgroundWorkKind::Workflow, "deploy"),
    ];
    let activity = derive_background_activity(&tasks).unwrap();
    assert_eq!(activity.total, 4);
    assert_eq!(activity.by_kind.get(&BackgroundWorkKind::Agent), Some(&2));
    assert_eq!(activity.by_kind.get(&BackgroundWorkKind::Bash), Some(&1));
    assert_eq!(
        activity.by_kind.get(&BackgroundWorkKind::Workflow),
        Some(&1)
    );
    assert_eq!(activity.by_kind.len(), 3);
    assert_eq!(activity.tasks, tasks);
}
