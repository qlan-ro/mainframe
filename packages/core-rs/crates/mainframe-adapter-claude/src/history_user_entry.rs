use super::*;
pub(super) fn convert_user_entry(
    entry: &Value,
    message: &Value,
    chat_id: &str,
) -> Option<ChatMessage> {
    if crate::history::history_prompt_groups::notification_summary(entry).is_some() {
        return None;
    }
    let skip_local_command_wrappers =
        entry.get("promptSource").is_none() && entry.get("origin").is_none();
    let raw_content = message.get("content");
    let mut content_blocks: Vec<MessageContent> = Vec::new();
    let tool_use_result = crate::history_subagents::tool_use_result(entry);
    match raw_content {
        Some(Value::String(s)) => {
            if s.starts_with("<task-notification>")
                || (skip_local_command_wrappers && crate::user_event::is_local_command_wrapper(s))
            {
                return None;
            }
            content_blocks.push(text_block(s.clone()));
        }
        Some(Value::Array(arr)) => {
            content_blocks.extend(build_tool_result_blocks(entry, message, tool_use_result));
            content_blocks.extend(extract_user_content_blocks(
                arr,
                &ExtractOpts {
                    skip_interrupted: true,
                    skip_local_command_wrappers,
                },
            ));
        }
        _ => {}
    }
    if content_blocks.is_empty() {
        return None;
    }
    let has_tool_result = content_blocks.iter().any(|b| {
        matches!(
            b,
            MessageContent::Node(MessageContentNode::ToolResult { .. })
        )
    });
    Some(ChatMessage {
        id: id_or_nanoid(entry),
        chat_id: chat_id.to_string(),
        r#type: if has_tool_result {
            ChatMessageType::ToolResult
        } else {
            ChatMessageType::User
        },
        content: content_blocks,
        timestamp: timestamp_or_now(entry),
        metadata: meta_or_none(history_meta()),
    })
}
pub(super) fn convert_queued_command_entry(entry: &Value, chat_id: &str) -> Option<ChatMessage> {
    let attachment = entry.get("attachment")?;
    let atype = attachment.get("type").and_then(Value::as_str);
    let mode = attachment.get("commandMode").and_then(Value::as_str);
    if atype != Some("queued_command") || mode != Some("prompt") {
        return None;
    }
    let prompt = attachment.get("prompt");
    let mut content_blocks: Vec<MessageContent> = Vec::new();
    match prompt {
        Some(Value::String(s)) => {
            if !s.trim().is_empty() {
                content_blocks.push(text_block(s.clone()));
            }
        }
        Some(Value::Array(arr)) => {
            content_blocks.extend(extract_user_content_blocks(
                arr,
                &ExtractOpts {
                    skip_interrupted: false,
                    skip_local_command_wrappers: false,
                },
            ));
        }
        _ => {}
    }
    if content_blocks.is_empty() {
        return None;
    }
    let timestamp = entry
        .get("timestamp")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            attachment
                .get("timestamp")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
        })
        .map(str::to_string)
        .unwrap_or_else(now_iso8601);
    Some(ChatMessage {
        id: id_or_nanoid(entry),
        chat_id: chat_id.to_string(),
        r#type: ChatMessageType::User,
        content: content_blocks,
        timestamp,
        metadata: Some(queued_command_metadata(attachment)),
    })
}

fn queued_command_metadata(attachment: &Value) -> HashMap<String, Value> {
    let mut metadata = HashMap::from([("steered".into(), Value::Bool(true))]);
    if let Some(uuid) = attachment.get("source_uuid").and_then(Value::as_str) {
        metadata.insert("providerInputUuid".into(), Value::String(uuid.to_owned()));
    }
    metadata
}

#[cfg(test)]
#[path = "history_user_entry_tests_sidecar.rs"]
mod sidecar_tests;
