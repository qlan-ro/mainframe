use super::*;
use mainframe_types::chat::MessageContent;
pub(super) fn handle_subagent_user_event(
    event: &Value,
    project_path: &str,
    st: &mut ClaudeSessionState,
    parent_tool_use_id: &str,
    sink: &dyn SessionSink,
) {
    let (blocks, artifacts) = subagent_user_blocks(
        event,
        project_path,
        &mut st.skill_path_cache,
        parent_tool_use_id,
    );
    // A subagent's publish changes the artifact just as the session's own would.
    for url in artifacts {
        sink.on_artifact_published(&url);
    }
    if !blocks.is_empty() {
        crate::session::emit_child(sink, event, parent_tool_use_id, blocks);
    }
}

/// A sub-agent's user record as the blocks the parent's transcript holds,
/// tagged with the launching call, plus the artifacts its results publish.
/// One conversion for the live stream and for history's preview of a child
/// (`history_agent_preview.rs`), so both show the same steps (#467).
pub(crate) fn subagent_user_blocks(
    event: &Value,
    project_path: &str,
    skills: &mut HashMap<String, String>,
    parent_tool_use_id: &str,
) -> (Vec<MessageContent>, Vec<String>) {
    let Some(message) = event.get("message") else {
        return (Vec::new(), Vec::new());
    };
    let is_synthetic = event_bool(event, &["isMeta", "is_meta", "isSynthetic", "is_synthetic"]);
    let mut collected: Vec<Value> = Vec::new();
    let mut artifacts = Vec::new();
    let content = message.get("content");
    if let Some(text) = content.and_then(Value::as_str) {
        collect_string(
            text,
            project_path,
            skills,
            parent_tool_use_id,
            is_synthetic,
            &mut collected,
        );
    } else {
        let tur = event
            .get("tool_use_result")
            .or_else(|| event.get("toolUseResult"));
        let results = build_tool_result_blocks(event, message, tur);
        artifacts = crate::artifact_publish::published_artifacts(&results);
        for r in results {
            let mut v = serde_json::to_value(&r).unwrap_or(Value::Null);
            if let Value::Object(map) = &mut v {
                map.insert(
                    "parentToolUseId".to_string(),
                    Value::String(parent_tool_use_id.to_string()),
                );
            }
            collected.push(v);
        }
        if let Some(blocks) = content.and_then(Value::as_array) {
            collect_blocks(
                blocks,
                project_path,
                skills,
                parent_tool_use_id,
                is_synthetic,
                &mut collected,
            );
        }
    }
    (blocks_to_message_content(&collected), artifacts)
}
pub(super) fn plan_file_path(text: &str) -> Option<String> {
    const MARKER: &str = "Your plan has been saved to: ";
    let i = text.find(MARKER)? + MARKER.len();
    let rest = &text[i..];
    if !rest.starts_with('/') {
        return None;
    }
    let path: String = rest.chars().take_while(|c| !c.is_whitespace()).collect();
    if path.ends_with(".md") {
        Some(path)
    } else {
        None
    }
}

fn collect_string(
    text: &str,
    project_path: &str,
    skills: &mut HashMap<String, String>,
    parent_tool_use_id: &str,
    is_synthetic: bool,
    collected: &mut Vec<Value>,
) {
    if let Some(skill_name) = command_name(text) {
        let cached = skills.get(&skill_name).cloned();
        let skill_path =
            cached.or_else(|| resolve_existing_skill_path(Some(project_path), &skill_name));
        if let Some(skill_path) = skill_path {
            skills.insert(skill_name.clone(), skill_path.clone());
            let body = read_skill_content(&skill_path).unwrap_or_default();
            collected.push(json!({
                "type": "skill_loaded",
                "skillName": skill_name,
                "path": skill_path,
                "content": body,
                "parentToolUseId": parent_tool_use_id,
            }));
        } else if !is_synthetic && !is_skill_wrapper(text) {
            collected.push(
                json!({ "type": "text", "text": text, "parentToolUseId": parent_tool_use_id }),
            );
        }
    } else if !is_synthetic {
        collected
            .push(json!({ "type": "text", "text": text, "parentToolUseId": parent_tool_use_id }));
    }
}

fn collect_blocks(
    blocks: &[Value],
    project_path: &str,
    skills: &mut HashMap<String, String>,
    parent_tool_use_id: &str,
    is_synthetic: bool,
    collected: &mut Vec<Value>,
) {
    for block in blocks {
        let ty = block.get("type").and_then(Value::as_str);
        if ty == Some("tool_result") {
            continue; // already handled above
        }
        if ty == Some("text") {
            let text = block.get("text").and_then(Value::as_str).unwrap_or("");
            if text.trim().is_empty() {
                continue;
            }
            if let Some(skill_block) =
                extract_skill_block(text, project_path, skills, Some(parent_tool_use_id))
            {
                collected.push(skill_block.to_value());
                continue;
            }
            if !is_synthetic && !is_skill_wrapper(text) {
                collected.push(
                    json!({ "type": "text", "text": text, "parentToolUseId": parent_tool_use_id }),
                );
            }
        }
    }
}
