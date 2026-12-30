use super::*;
pub(super) fn handle_system_event(session: &ClaudeSession, event: &Value, sink: &dyn SessionSink) {
    crate::transcript_presentation::observe_system(session, event);
    let subtype = event.get("subtype").and_then(Value::as_str);
    if matches!(subtype, Some("init" | "status")) {
        session.note_reported_bypass(event);
        session.record_permission_mode(
            reported_permission_mode(&event["permissionMode"]),
            subtype == Some("init"),
            sink,
        );
    }
    match subtype {
        Some("init") => handle_init(session, event, sink),
        Some("compact_boundary") if event["parent_tool_use_id"].is_null() => {
            session.complete_compaction();
            sink.on_compact(event.get("uuid").and_then(Value::as_str));
        }
        Some("hook_started" | "hook_response") if event["hook_event"] == "Stop" => {
            handle_stop_hook(session, event, sink);
        }
        Some("session_state_changed") if event["state"] == "idle" => {
            let mut state = session.state.lock_recover();
            if !state.active_stop_hooks.is_empty() {
                state.active_stop_hooks.clear();
                drop(state);
                sink.on_stop_hook_status(None);
            }
        }
        Some("api_error") => handle_retry(session, event, sink),
        Some("task_started") => handle_task_started(session, event, sink),
        Some("task_updated") => handle_task_updated(session, event, sink),
        Some("task_notification") => handle_task_notification(session, event),
        Some("status") if event["parent_tool_use_id"].is_null() => {
            session.handle_compact_status(event, sink);
        }
        Some("task_progress") => {
            let st = session.state.lock_recover();
            crate::workflow_events::handle_task_progress(&st, event);
        }
        _ => {}
    }
}

fn handle_stop_hook(session: &ClaudeSession, event: &Value, sink: &dyn SessionSink) {
    let Some(id) = event["hook_id"].as_str().filter(|id| !id.is_empty()) else {
        return;
    };
    let name = event["hook_name"].as_str().filter(|name| !name.is_empty());
    let started = event["subtype"] == "hook_started";
    let (active, finished) = {
        let mut state = session.state.lock_recover();
        let hooks = &mut state.active_stop_hooks;
        let finished = if started {
            hooks.insert(id.to_owned(), name.unwrap_or("Stop").to_owned());
            None
        } else {
            hooks.remove(id)
        };
        (hooks.values().next().cloned(), finished)
    };
    let status = active.map(|name| format!("Running Stop hook {name}…"));
    sink.on_stop_hook_status(status.as_deref());
    let exit_code = event["exit_code"].as_i64();
    if !started
        && exit_code != Some(2)
        && (event["outcome"] == "error" || exit_code.is_some_and(|code| code != 0))
    {
        let name = finished.as_deref().or(name).unwrap_or("Stop");
        sink.on_cli_message(&format!("Stop hook {name} failed."));
    }
}

pub(crate) fn reported_permission_mode(
    value: &Value,
) -> Option<mainframe_types::settings::PermissionMode> {
    use mainframe_types::settings::PermissionMode;

    match value.as_str()? {
        "default" => Some(PermissionMode::Default),
        "acceptEdits" => Some(PermissionMode::AcceptEdits),
        "auto" => Some(PermissionMode::Auto),
        "bypassPermissions" => Some(PermissionMode::Yolo),
        "plan" => Some(PermissionMode::Plan),
        _ => None,
    }
}

fn handle_init(session: &ClaudeSession, event: &Value, sink: &dyn SessionSink) {
    let session_id = event
        .get("session_id")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    session.caches.prompt_snapshot.on_init(&session_id);
    session.state.lock_recover().chat_id = session_id.clone();
    session.set_status(mainframe_types::adapter::AdapterProcessStatus::Ready);
    sink.on_init(&session_id);
    if let Some(commands) = crate::slash_catalog::slash_commands(event, &session.caches.commands) {
        sink.on_available_commands(commands);
    }
}

fn handle_retry(session: &ClaudeSession, event: &Value, sink: &dyn SessionSink) {
    session.state.lock_recover().presentation.invalidate(sink);
    let attempt = event
        .get("retryAttempt")
        .and_then(Value::as_i64)
        .unwrap_or(0);
    let reason = event
        .get("error")
        .and_then(Value::as_str)
        .map(str::to_string);
    session.state.lock_recover().partial.clear();
    sink.on_api_retry(attempt, reason);
}

fn handle_task_started(session: &ClaudeSession, event: &Value, _sink: &dyn SessionSink) {
    let Some(task_id) = task_event_id(session, event) else {
        return;
    };
    let task_id = task_id.to_owned();
    let mut st = session.state.lock_recover();
    let tool_use_id = event["tool_use_id"].as_str().map(str::to_owned);
    if let Some(call) = &tool_use_id {
        st.presentation.task_started(&task_id, call);
    }
    let original_parent = st
        .active_tasks
        .get(&task_id)
        .map_or_else(|| tool_use_id.clone(), |task| task.original_parent.clone());
    st.active_tasks.insert(
        task_id.clone(),
        crate::session::ActiveTask {
            completed: false,
            tool_use_id,
            original_parent,
            task_type: event
                .get("task_type")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            command: event
                .get("command")
                .and_then(Value::as_str)
                .map(str::to_string),
        },
    );
    if !st.mainframe_chat_id.is_empty() {
        let chat_id = st.mainframe_chat_id.clone();
        let vendor_session_id = st.chat_id.clone();
        let real_cwd = st.real_project_path.clone();
        st.task_events.handle_task_started(
            &chat_id,
            task_started_payload(event, task_id),
            TaskStartedCtx {
                vendor_session_id,
                real_cwd,
            },
        );
    }
}

fn handle_task_updated(session: &ClaudeSession, event: &Value, _sink: &dyn SessionSink) {
    let st = session.state.lock_recover();
    if !st.mainframe_chat_id.is_empty() {
        let chat_id = st.mainframe_chat_id.clone();
        let loc = crate::workflow_events::record_location(&st);
        st.task_events.handle_task_updated(
            &chat_id,
            crate::workflow_events::task_updated_payload(event),
            loc,
        );
    }
}

fn task_event_id<'a>(session: &ClaudeSession, event: &'a Value) -> Option<&'a str> {
    let task_id = event["task_id"].as_str().filter(|id| !id.is_empty());
    if task_id.is_none() {
        tracing::debug!(session_id = %session.id, "task event missing task id");
    }
    task_id
}

fn handle_task_notification(session: &ClaudeSession, event: &Value) {
    let Some(task_id) = task_event_id(session, event) else {
        return;
    };
    let text = |key| event.get(key).and_then(Value::as_str).map(str::to_string);
    let usage = event.get("usage").map(|u| TaskNotificationUsage {
        total_tokens: u.get("total_tokens").and_then(Value::as_i64).unwrap_or(0),
        tool_uses: u.get("tool_uses").and_then(Value::as_i64).unwrap_or(0),
        duration_ms: u.get("duration_ms").and_then(Value::as_i64).unwrap_or(0),
    });
    finish_task(
        session,
        TaskNotificationPayload {
            task_id: task_id.to_owned(),
            status: text("status").unwrap_or_default(),
            output_file: text("output_file"),
            summary: text("summary"),
            usage,
        },
        event["tool_use_id"].as_str(),
    );
}

fn finish_task(session: &ClaudeSession, payload: TaskNotificationPayload, call: Option<&str>) {
    let mut st = session.state.lock_recover();
    if let Some(task) = st.active_tasks.get_mut(&payload.task_id) {
        if call.is_some() && call != task.tool_use_id.as_deref() {
            return;
        }
        if task.task_type == "local_agent" && task.tool_use_id.is_some() {
            if call.is_some() {
                task.completed = true;
            }
        } else {
            st.active_tasks.remove(&payload.task_id);
        }
    }
    if !st.mainframe_chat_id.is_empty() {
        let loc = crate::workflow_events::record_location(&st);
        st.task_events
            .handle_task_notification(&st.mainframe_chat_id, payload, loc);
    }
}

fn task_started_payload(event: &Value, task_id: String) -> TaskStartedPayload {
    TaskStartedPayload {
        task_id,
        tool_use_id: event
            .get("tool_use_id")
            .and_then(Value::as_str)
            .map(str::to_string),
        description: event
            .get("description")
            .and_then(Value::as_str)
            .map(str::to_string),
        task_type: event
            .get("task_type")
            .and_then(Value::as_str)
            .map(str::to_string),
        workflow_name: event
            .get("workflow_name")
            .and_then(Value::as_str)
            .map(str::to_string),
        is_backgrounded: event.get("is_backgrounded").and_then(Value::as_bool),
    }
}

pub(crate) fn handle_synthetic_task_notification(session: &ClaudeSession, event: &Value) {
    use crate::history::history_prompt_groups::{notification_body, notification_field};

    if event.get("isSynthetic").and_then(Value::as_bool) != Some(true)
        || event
            .get("parent_tool_use_id")
            .and_then(Value::as_str)
            .is_some()
    {
        return;
    }
    let Some(payload) = notification_body(event) else {
        return;
    };
    let field = |open, close| notification_field(payload, open, close);
    let (Some(task_id), Some(status)) = (
        field("<task-id>", "</task-id>"),
        field("<status>", "</status>"),
    ) else {
        return;
    };
    if !matches!(
        status,
        "completed" | "failed" | "stopped" | "killed" | "cancelled"
    ) {
        return;
    }
    finish_task(
        session,
        TaskNotificationPayload {
            task_id: task_id.to_string(),
            status: if status == "cancelled" {
                "stopped"
            } else {
                status
            }
            .to_string(),
            output_file: None,
            summary: field("<summary>", "</summary>").map(str::to_string),
            usage: None,
        },
        field("<tool-use-id>", "</tool-use-id>"),
    );
}
