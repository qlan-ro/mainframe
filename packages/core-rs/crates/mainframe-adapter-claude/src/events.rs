use mainframe_types::sync::LockExt as _;
use serde_json::Value;

use mainframe_adapter_api::{AdapterError, SessionSink};
use mainframe_types::acp::update::{Notice, NoticeSeverity};
use mainframe_types::adapter::{
    ContextUsage, ControlRequest, ControlUpdate, MessageUsage, SessionResult,
};

use crate::assistant_event::handle_assistant_event;
use crate::quota_rate_limit::{normalize_rate_limit_event, rejected_limit};
use crate::session::ClaudeSession;
use crate::task_events::{
    TaskNotificationPayload, TaskNotificationUsage, TaskStartedCtx, TaskStartedPayload,
};
use crate::user_event::handle_user_event;

pub fn handle_stdout(session: &ClaudeSession, chunk: &[u8], sink: &dyn SessionSink) {
    let lines: Vec<(String, usize)> = {
        let mut st = session.state.lock_recover();
        st.buffer.extend_from_slice(chunk);
        let mut parts = st.buffer.split(|byte| *byte == b'\n').collect::<Vec<_>>();
        let pending = parts.pop().unwrap_or_default().to_vec();
        let lines = parts
            .into_iter()
            .map(|line| (String::from_utf8_lossy(line).into_owned(), line.len()))
            .collect();
        st.buffer = pending;
        lines
    };

    for (line, bytes) in lines {
        if line.trim().is_empty() {
            continue;
        }
        if let Ok(event) = serde_json::from_str::<Value>(line.trim()) {
            if !matches!(
                event["subtype"].as_str(),
                Some("hook_started" | "hook_progress" | "hook_response")
            ) {
                tracing::trace!(
                    session_id = %session.id,
                    event_type = event["type"].as_str(),
                    subtype = event["subtype"].as_str(),
                    bytes,
                    "stream-json line"
                );
            }
            // Mainframe also measures an idle chat, which must not keep its process alive.
            let measured = event.pointer("/response/response/totalTokens").is_some();
            if !measured
                && !session.compaction_suppressing()
                && !session.is_retired_maintenance_event(&event)
            {
                session.bump_last_activity();
            }
            handle_event(session, &event, sink);
        }
    }
}
fn is_informational(message: &str) -> bool {
    let lower = message.to_lowercase();
    lower.starts_with("debugger")
        || lower.starts_with("warning:")
        || lower.starts_with("deprecationwarning")
        || lower.starts_with("experimentalwarning")
        || is_node_prefix(message)
        || message.starts_with("Cloning into")
}
fn is_node_prefix(message: &str) -> bool {
    let Some(rest) = message.strip_prefix("(node:") else {
        return false;
    };
    let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
    !digits.is_empty() && rest[digits.len()..].starts_with(')')
}

fn is_trust_not_trusted(lower: &str) -> bool {
    lower.contains("has not been trusted")
}
fn is_trust_permissions(lower: &str) -> bool {
    lower.contains("permissions.allow") || lower.contains("hastrustdialogaccepted")
}

pub(crate) enum StderrLine {
    Ignore,
    Notice(NoticeSeverity, &'static str),
    Diagnostic,
}

pub(crate) fn classify_stderr(line: &str, in_notices: &mut bool) -> StderrLine {
    let continuation = *in_notices
        && (line.starts_with("  policyHelper (") || line.starts_with("  policyHelper: "));
    let message = line.trim();
    *in_notices = continuation || message == "Managed settings notices:";
    if message.is_empty()
        || continuation
        || is_informational(message)
        || message.starts_with("[claude-code:unrecognized_model] ")
    {
        return StderrLine::Ignore;
    }
    if *in_notices {
        return StderrLine::Notice(
            NoticeSeverity::Info,
            "Claude reported a managed settings notice. Check /status for details.",
        );
    }
    if message.starts_with("Two Claude Code config files exist: this run uses ") {
        return StderrLine::Notice(
            NoticeSeverity::Warning,
            "Claude found two config files and is using only one of them.",
        );
    }
    let notice = message.trim_start_matches(['⚠', '\u{fe0f}', ' ']);
    if notice.starts_with("claude.ai connectors are disabled because ") {
        return StderrLine::Notice(
            NoticeSeverity::Info,
            "Claude account connectors are unavailable while using API or proxy authentication.",
        );
    }
    StderrLine::Diagnostic
}

pub(crate) fn handle_stderr(
    session: &ClaudeSession,
    line: &str,
    sink: &dyn SessionSink,
    in_notices: &mut bool,
) {
    let kind = classify_stderr(line, in_notices);
    if session.compaction_suppressing() {
        return;
    }
    match kind {
        StderrLine::Ignore => return,
        StderrLine::Notice(severity, title) => return sink.on_notice(Notice::new(severity, title)),
        StderrLine::Diagnostic => {}
    }
    let message = line.trim();
    let lower = message.to_lowercase();
    if is_trust_not_trusted(&lower) && is_trust_permissions(&lower) {
        sink.on_trust_required(&session.project_path);
        return;
    }
    sink.on_error(AdapterError::Message(message.to_string()));
}

fn handle_rate_limit_event(session: &ClaudeSession, event: &Value, sink: &dyn SessionSink) {
    if session.is_endpoint_session() {
        return;
    }
    let info = event.get("rate_limit_info");
    let now = mainframe_types::time::now_ms();
    session.state.lock_recover().limit_reached = info.and_then(rejected_limit);
    if let Some(quota) = normalize_rate_limit_event(info, now) {
        sink.on_provider_quota("claude", quota);
    }
}

fn handle_event(session: &ClaudeSession, event: &Value, sink: &dyn SessionSink) {
    let event = &*session.state.lock_recover().calls.screen(event);
    dispatch_event(session, event, sink);
    crate::live_agent_facts::observe(session, event, sink);
    crate::quiescence::observe(session, event, sink);
}

fn dispatch_event(session: &ClaudeSession, event: &Value, sink: &dyn SessionSink) {
    session
        .cache_evidence
        .lock_recover()
        .observe(event, session.is_endpoint_session());
    if session.handle_maintenance_event(event, sink) {
        return;
    }
    let ty = event.get("type").and_then(Value::as_str);
    tracing::debug!(
        session_id = %session.id,
        r#type = ?ty,
        subtype = ?event.get("subtype"),
        "claude event"
    );
    session.settle_compaction(event, sink);
    let rejected_stop = session.state.lock_recover().rejection_stop.observe(event);
    match ty {
        Some("system") => handle_system_event(session, event, sink),
        Some("assistant") => handle_assistant_event(session, event, sink),
        Some("user") => handle_user_event(session, event, sink),
        Some("control_request") => handle_control_request_event(session, event, sink),
        Some("control_cancel_request") => handle_control_cancel_request_event(event, sink),
        Some("control_response") => handle_control_response_event(session, event, sink),
        Some("rate_limit_event") => handle_rate_limit_event(session, event, sink),
        Some("stream_event") => {
            crate::partial_stream::handle_stream_event(session, event, sink);
        }
        Some("result") => {
            if event
                .get("parent_tool_use_id")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .is_some()
            {
                tracing::debug!(
                    session_id = %session.id,
                    "skipping subagent result event (parent_tool_use_id present)"
                );
                return;
            }
            handle_result_event(session, event, sink, rejected_stop);
        }
        _ => {
            tracing::debug!(
                session_id = %session.id,
                r#type = ?ty,
                "unhandled event type"
            );
        }
    }
}

#[cfg(test)]
#[path = "events_tests_support.rs"]
pub(crate) mod tests;

#[path = "event_system.rs"]
mod event_system;
use event_system::*;
pub(crate) use event_system::{handle_synthetic_task_notification, reported_permission_mode};
#[path = "event_control.rs"]
mod event_control;
pub(crate) use event_control::handle_control_response_event;
use event_control::{handle_control_cancel_request_event, handle_control_request_event};
#[path = "event_result.rs"]
mod event_result;
use event_result::*;
