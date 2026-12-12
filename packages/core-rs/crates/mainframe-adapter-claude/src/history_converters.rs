use std::collections::HashMap;
use std::path::Path;

use mainframe_types::adapter::MessageUsage;
use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode};
use mainframe_types::content::LeafContent;
use mainframe_types::time::now_iso8601;
use serde_json::Value;

use crate::history_tool_result::{build_tool_result_blocks, js_truthy};

pub(crate) fn synthesize_command_error(entry: &Value, chat_id: &str) -> Option<Vec<ChatMessage>> {
    let entry_type = entry.get("type")?.as_str()?;
    let (content, name) = match entry_type {
        "user" => {
            let message = entry.get("message")?;
            if message.get("role")?.as_str()? != "user" {
                return None;
            }
            let content = message.get("content")?.as_str()?;
            (content, match_legacy_command_error(entry, content)?)
        }
        "system"
            if entry.get("subtype")?.as_str()? == "informational"
                && entry.get("level")?.as_str()? == "warning"
                && !entry.get("isMeta")?.as_bool()?
                && entry.get("message").is_none() =>
        {
            let content = entry.get("content")?.as_str()?;
            (content, match_disabled_command(content)?)
        }
        _ => return None,
    };
    let cmd = format!("/{name}");
    let uuid = uuid_or_nanoid_nullish(entry);
    let timestamp = timestamp_or_now_nullish(entry);
    Some(vec![
        ChatMessage {
            id: format!("unknown-cmd-user-{uuid}"),
            chat_id: chat_id.to_string(),
            r#type: ChatMessageType::User,
            content: vec![text_block(cmd)],
            timestamp: timestamp.clone(),
            metadata: None,
        },
        ChatMessage {
            id: format!("unknown-cmd-err-{uuid}"),
            chat_id: chat_id.to_string(),
            r#type: ChatMessageType::System,
            content: vec![text_block(content.to_string())],
            timestamp,
            metadata: None,
        },
    ])
}
fn match_disabled_command(content: &str) -> Option<&str> {
    let (name, reason) = content.strip_prefix('/')?.split_once(' ')?;
    let name = command_name(name)?;
    let unavailable = reason
        .strip_prefix("isn't available with ")
        .is_some_and(|text| {
            text.ends_with(". See https://code.claude.com/docs/en/feature-availability")
        })
        || reason
            .strip_prefix("isn't available while ")
            .is_some_and(|text| {
                let text = text.strip_suffix(" Your admin set it.").unwrap_or(text);
                text.strip_suffix(" is set.").is_some_and(|variable| {
                    !variable.is_empty()
                        && variable
                            .bytes()
                            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
                })
            })
        || reason
            .strip_prefix("needs a Claude subscription. ")
            .is_some_and(|text| {
                matches!(
                    text,
                    "Run /login to sign in with one."
                        | "Run /status to see how this session is signed in."
                        | "This session uses ANTHROPIC_AUTH_TOKEN instead."
                        | "This session uses ANTHROPIC_API_KEY instead."
                        | "This session uses apiKeyHelper instead."
                )
            });
    (unavailable || plugin_refusal(reason)).then_some(name)
}

fn match_legacy_command_error<'a>(entry: &Value, content: &'a str) -> Option<&'a str> {
    if entry
        .get("isVisibleInTranscriptOnly")
        .and_then(Value::as_bool)
        == Some(true)
    {
        let name = content.strip_prefix("Unknown skill: ")?;
        return command_name(name.strip_prefix('/').unwrap_or(name));
    }
    let name = content.strip_prefix("Unknown command: /").or_else(|| {
        content
            .strip_prefix('/')?
            .strip_suffix(" isn't available in this session.")
    })?;
    command_name(name)
}

fn command_name(name: &str) -> Option<&str> {
    (!name.is_empty()
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_:".contains(c)))
    .then_some(name)
}

pub(crate) fn synthesize_skill_loaded_from_user_entry(
    entry: &Value,
    chat_id: &str,
) -> Option<ChatMessage> {
    let content = entry.get("message").and_then(|m| m.get("content"))?;
    let arr = content.as_array()?;
    if arr.is_empty() {
        return None;
    }
    let first = &arr[0];
    if first.get("type").and_then(Value::as_str) != Some("text") {
        return None;
    }
    let text = first.get("text").and_then(Value::as_str)?;
    let base_dir = match_base_dir(text)?;
    let base_dir = base_dir.trim();
    let skill_name = Path::new(base_dir)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let skill_path = if Path::new(base_dir).extension().is_some() {
        base_dir.to_string()
    } else {
        Path::new(base_dir)
            .join("SKILL.md")
            .to_string_lossy()
            .to_string()
    };
    let skill_content = strip_base_dir_line(text).trim().to_string();
    let uuid = uuid_or_nanoid_nullish(entry);
    Some(ChatMessage {
        id: format!("skill-loaded-{uuid}"),
        chat_id: chat_id.to_string(),
        r#type: ChatMessageType::System,
        content: vec![MessageContent::Leaf(LeafContent::SkillLoaded {
            skill_name,
            path: skill_path,
            content: skill_content,
            parent_tool_use_id: None,
        })],
        timestamp: timestamp_or_now_nullish(entry),
        metadata: None,
    })
}

pub struct ExtractOpts {
    pub skip_interrupted: bool,
    pub skip_local_command_wrappers: bool,
}
pub(crate) fn extract_user_content_blocks(
    blocks: &[Value],
    opts: &ExtractOpts,
) -> Vec<MessageContent> {
    let mut result: Vec<MessageContent> = Vec::new();
    for block in blocks {
        let btype = block.get("type").and_then(Value::as_str);
        if btype == Some("text") {
            let text = block.get("text").and_then(Value::as_str);
            if opts.skip_interrupted {
                let t = text.unwrap_or("");
                if !t.starts_with("[Request interrupted")
                    && !(opts.skip_local_command_wrappers
                        && crate::user_event::is_local_command_wrapper(t))
                {
                    result.push(text_block(t.to_string()));
                }
            } else if let Some(t) = text
                && !t.trim().is_empty()
            {
                result.push(text_block(t.to_string()));
            }
        } else if btype == Some("image")
            && let Some(source) = block.get("source")
            && source.get("type").and_then(Value::as_str) == Some("base64")
        {
            result.push(MessageContent::Leaf(LeafContent::Image {
                media_type: source
                    .get("media_type")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                // Copied once, straight into the allocation every later copy
                // of this image (display, encoded items) shares.
                data: source
                    .get("data")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .into(),
                parent_tool_use_id: None,
            }));
        }
    }
    result
}

pub fn convert_history_entry(
    entry: &Value,
    chat_id: &str,
    seen_api_message_ids: &mut std::collections::HashSet<String>,
) -> Option<ChatMessage> {
    let entry_type = entry.get("type").and_then(Value::as_str);
    if entry_type == Some("attachment") {
        return convert_queued_command_entry(entry, chat_id);
    }
    if entry_type == Some("system")
        && entry.get("subtype").and_then(Value::as_str) == Some("compact_boundary")
    {
        return Some(compaction_message(entry, chat_id));
    }
    if entry_type == Some("result")
        && entry.get("subtype").and_then(Value::as_str) == Some("error_during_execution")
        && !matches!(entry.get("is_error"), Some(Value::Bool(false)))
    {
        return Some(ChatMessage {
            id: id_or_nanoid(entry),
            chat_id: chat_id.to_string(),
            r#type: ChatMessageType::Error,
            content: vec![MessageContent::Node(MessageContentNode::Error {
                message: "Session ended unexpectedly".to_string(),
                parent_tool_use_id: None,
            })],
            timestamp: timestamp_or_now(entry),
            metadata: meta_or_none(history_meta()),
        });
    }
    if entry_type != Some("user") && entry_type != Some("assistant") {
        return None;
    }
    let message = match entry.get("message") {
        Some(m) if js_truthy(Some(m)) => m,
        _ => return None,
    };
    if entry_type == Some("user") {
        return convert_user_entry(entry, message, chat_id);
    }
    if entry_type == Some("assistant") {
        return convert_assistant_entry(entry, message, chat_id, seen_api_message_ids);
    }
    None
}

#[path = "history_entry_helpers.rs"]
mod history_entry_helpers;
#[cfg(test)]
#[path = "history_converters_tests.rs"]
mod tests;
pub(crate) use history_entry_helpers::match_base_dir;
use history_entry_helpers::*;
#[path = "history_assistant_entry.rs"]
mod history_assistant_entry;
use history_assistant_entry::*;
#[path = "history_user_entry.rs"]
mod history_user_entry;
use history_user_entry::*;

fn compaction_message(entry: &Value, chat_id: &str) -> ChatMessage {
    let mut meta = history_meta();
    meta.insert("internal".to_string(), Value::Bool(true));
    ChatMessage {
        id: id_or_nanoid(entry),
        chat_id: chat_id.to_string(),
        r#type: ChatMessageType::System,
        content: vec![MessageContent::Node(MessageContentNode::Compaction {
            compaction: None,
            parent_tool_use_id: None,
        })],
        timestamp: timestamp_or_now(entry),
        metadata: Some(meta),
    }
}
