use mainframe_types::sync::LockExt as _;

use serde_json::{Value, json};

use mainframe_adapter_api::{LoadedSkill, SessionSink};
use mainframe_types::context::SkillFileEntry;

use crate::assistant_event::blocks_to_message_content;
use crate::history_tool_result::{build_tool_result_blocks, extract_tool_result_content};
use crate::session::{ClaudeSession, ClaudeSessionState};
use crate::skill_path::SkillLookup;
const COMPACT_SUMMARY_PREAMBLE: &str =
    "This session is being continued from a previous conversation that ran out of context";

pub(crate) fn is_local_command_wrapper(text: &str) -> bool {
    let text = text.trim();
    if is_skill_wrapper(text) {
        return true;
    }
    [
        ("<local-command-stdout>", "</local-command-stdout>"),
        ("<local-command-stderr>", "</local-command-stderr>"),
        ("<local-command-caveat>", "</local-command-caveat>"),
    ]
    .iter()
    .any(|(open, close)| {
        text.strip_prefix(open)
            .and_then(|body| body.split_once(close))
            .is_some_and(|(_, rest)| rest.is_empty())
    })
}

fn is_interrupt_marker(trimmed: &str) -> bool {
    const PREFIX: &str = "[Request interrupted by user";
    trimmed.starts_with(PREFIX)
        && trimmed.ends_with(']')
        && !trimmed[PREFIX.len()..trimmed.len() - 1].contains(']')
}

pub(crate) fn handle_user_event(session: &ClaudeSession, event: &Value, sink: &dyn SessionSink) {
    crate::transcript_presentation::observe_user(session, event, sink);
    if crate::history::history_prompt_groups::notification_summary(event).is_some() {
        crate::events::handle_synthetic_task_notification(session, event);
        return;
    }
    if event.get("isCompactSummary").and_then(Value::as_bool) == Some(true) {
        return;
    }
    let is_replay = event_bool(event, &["isReplay", "is_replay"]);
    report_replay(session, event, sink, is_replay);
    let is_meta = event_bool(event, &["isMeta", "is_meta", "isSynthetic", "is_synthetic"]);
    let Some(message) = event.get("message") else {
        return;
    };
    let content = message.get("content");
    if content.is_none() {
        return;
    }

    let skills = SkillLookup::new(Some(&session.project_path));
    let mut guard = session.state.lock_recover();
    let st: &mut ClaudeSessionState = &mut guard;
    if let Some(parent) = event
        .get("parent_tool_use_id")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
    {
        let parent = crate::session::child_call(&st.active_tasks, event, parent).to_owned();
        handle_subagent_user_event(event, &skills, &parent, sink);
        return;
    }
    if let Some(text) = content.and_then(Value::as_str) {
        handle_user_text(text, &skills, sink, is_replay, is_meta);
        return;
    }
    handle_user_blocks(event, message, st, sink, &skills, is_replay, is_meta);
}

#[path = "user_event_content.rs"]
mod content;
#[path = "user_event_tools.rs"]
mod tools;
pub(crate) use content::history_skill;
use content::*;
pub(crate) use tools::subagent_user_blocks;
use tools::*;

fn report_replay(session: &ClaudeSession, event: &Value, sink: &dyn SessionSink, is_replay: bool) {
    let message_obj = event.get("message");
    let uuid = event
        .get("uuid")
        .and_then(Value::as_str)
        .or_else(|| {
            message_obj
                .and_then(|m| m.get("uuid"))
                .and_then(Value::as_str)
        })
        .or_else(|| {
            message_obj
                .and_then(|m| m.get("id"))
                .and_then(Value::as_str)
        });
    if is_replay {
        if let Some(uuid) = uuid {
            sink.on_queued_processed(uuid);
        } else {
            tracing::warn!(
                session_id = %session.id,
                "isReplay user event without recognizable uuid — queued flag may strand"
            );
        }
    }
}

fn handle_user_text(
    text: &str,
    skills: &SkillLookup,
    sink: &dyn SessionSink,
    is_replay: bool,
    is_meta: bool,
) {
    if let Some(skill) = command_block(text, skills) {
        emit_skill(skill, sink);
        return;
    }
    if !is_replay && !is_meta && command_name(text).is_none() {
        let trimmed = text.trim();
        if !trimmed.is_empty()
            && !is_local_command_wrapper(trimmed)
            && !trimmed.starts_with(COMPACT_SUMMARY_PREAMBLE)
        {
            sink.on_cli_message(trimmed);
        }
    }
}

fn handle_user_blocks(
    event: &Value,
    message: &Value,
    st: &mut ClaudeSessionState,
    sink: &dyn SessionSink,
    skills: &SkillLookup,
    is_replay: bool,
    is_meta: bool,
) {
    let content = message.get("content");
    let tur = event
        .get("tool_use_result")
        .or_else(|| event.get("toolUseResult"));
    let tool_result_content = build_tool_result_blocks(event, message, tur);
    if !tool_result_content.is_empty() {
        let vendor_id = event
            .get("uuid")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let published = crate::artifact_publish::published_artifacts(&tool_result_content);
        sink.on_tool_result(tool_result_content, vendor_id);
        for url in published {
            sink.on_artifact_published(&url);
        }
    }

    let Some(blocks) = content.and_then(Value::as_array) else {
        return;
    };
    for block in blocks {
        handle_user_block(block, st, sink, skills, is_replay, is_meta);
    }
}

fn handle_user_block(
    block: &Value,
    st: &mut ClaudeSessionState,
    sink: &dyn SessionSink,
    skills: &SkillLookup,
    is_replay: bool,
    is_meta: bool,
) {
    let ty = block.get("type").and_then(Value::as_str);
    if ty == Some("tool_result") {
        let text = extract_tool_result_content(block.get("content"));
        crate::workflow_events::link_launch(st, &text);
        let plan_path = plan_file_path(&text);
        if let Some(p) = plan_path {
            sink.on_plan_file(p.trim());
        }
    } else if ty == Some("text") {
        let text = block.get("text").and_then(Value::as_str).unwrap_or("");
        if text.trim().is_empty() {
            return;
        }
        if let Some(skill) = extract_skill_block(text, skills) {
            emit_skill(skill, sink);
            return;
        }
        if !is_replay && !is_meta {
            let trimmed = text.trim();
            if !is_local_command_wrapper(trimmed)
                && !is_interrupt_marker(trimmed)
                && !trimmed.starts_with(COMPACT_SUMMARY_PREAMBLE)
            {
                sink.on_cli_message(trimmed);
            }
        }
    }
}

fn emit_skill(skill: LoadedSkill, sink: &dyn SessionSink) {
    let file = SkillFileEntry {
        path: skill.path.clone(),
        display_name: skill.skill_name.clone(),
    };
    sink.on_skill_loaded(skill);
    sink.on_skill_file(file);
}
