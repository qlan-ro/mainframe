//! One read of a Claude transcript: each record in file order, turned into
//! messages, with the state that spans records (the turn in progress, prompt
//! groups, sub-agent tools and results, duplicate ids).

use super::*;
use crate::history_tool_result::js_truthy;
use crate::tool_denial::{interruption_text, is_interruption_marker};
use mainframe_types::transcript_presentation::{
    PRESENTATION_CONTEXT_KEY, PresentationPhase, PresentationState, TranscriptPresentation,
};

#[derive(Default)]
pub(super) struct HistoryLoad {
    pub(super) messages: Vec<ChatMessage>,
    pub(super) agent_tools: HashMap<String, Vec<MessageContent>>,
    pub(super) subagent_tool_results: HashMap<String, MessageContent>,
    pub(super) seen_uuids: HashSet<String>,
    pub(super) seen_api_message_ids: HashSet<String>,
    pub(super) agent_id_to_parent_tool_use_id: HashMap<String, String>,
    pub(super) prompt_groups: PromptGroups,
    pub(super) turn_running: bool,
    turn_start: usize,
    rejection_stop: crate::tool_denial::RejectionStop,
}
impl HistoryLoad {
    pub(super) fn entry(&mut self, entry: &Value, session_id: &str, is_subagent_file: bool) {
        if !is_subagent_file {
            self.observe_turn_boundary(entry, session_id);
        }
        if (!is_subagent_file && self.rejection_stop.observe(entry))
            || self.filtered(entry, session_id, is_subagent_file)
        {
            return;
        }
        if entry.get("type").and_then(Value::as_str) == Some("user")
            && !is_strict_true(entry.get("isVisibleInTranscriptOnly"))
        {
            capture_agent_id_mapping(entry, &mut self.agent_id_to_parent_tool_use_id);
        }

        if is_strict_true(entry.get("isSidechain")) {
            return;
        }

        if let Some(synthesized) = synthesize_command_error(entry, session_id) {
            for m in synthesized {
                if self.seen_uuids.contains(&m.id) {
                    continue;
                }
                self.seen_uuids.insert(m.id.clone());
                self.messages.push(m);
            }
            return;
        }
        if is_strict_true(entry.get("isVisibleInTranscriptOnly")) {
            return;
        }

        if entry.get("type").and_then(Value::as_str) == Some("progress")
            && entry
                .get("data")
                .and_then(|d| d.get("type"))
                .and_then(Value::as_str)
                == Some("agent_progress")
        {
            collect_agent_progress_tools(entry, &mut self.agent_tools);
            return;
        }

        let mut msg = match convert_history_entry(entry, session_id, &mut self.seen_api_message_ids)
        {
            Some(m) => m,
            None => return,
        };
        if self.seen_uuids.contains(&msg.id) {
            return;
        }
        self.seen_uuids.insert(msg.id.clone());
        self.classify_turn_entry(entry, &mut msg);
        self.messages.push(msg);
    }
    fn observe_turn_boundary(&mut self, entry: &Value, session_id: &str) {
        if let Some(marker) = interruption_marker(entry) {
            self.stamp_cancelled(session_id, marker);
            self.turn_running = false;
            self.turn_start = self.messages.len();
        }
        self.prompt_groups
            .observe(entry, session_id, self.turn_running);
        if entry["type"] == "result" {
            self.turn_running = false;
            self.turn_start = self.messages.len();
        }
    }

    fn classify_turn_entry(&mut self, entry: &Value, message: &mut ChatMessage) {
        match entry.get("type").and_then(Value::as_str) {
            Some("attachment") if message.r#type == ChatMessageType::User => {
                if !self.turn_running {
                    if let Some(meta) = &mut message.metadata {
                        meta.remove("steered");
                    }
                    self.turn_start = self.messages.len();
                }
                self.turn_running = true;
            }
            Some("user") if message.r#type == ChatMessageType::User => {
                if !self.turn_running {
                    self.turn_start = self.messages.len();
                }
                self.turn_running = true;
            }
            Some("assistant") => {
                self.prompt_groups.track(self.messages.len(), entry);
                let reason = entry
                    .get("message")
                    .and_then(|m| m.get("stop_reason"))
                    .and_then(Value::as_str);
                self.turn_running =
                    !matches!(reason, Some("end_turn" | "stop_sequence" | "max_tokens"));
            }
            _ => {}
        }
    }

    pub(super) fn finish(mut self) -> Vec<ChatMessage> {
        std::mem::take(&mut self.prompt_groups).apply(&mut self.messages);
        if !self.agent_tools.is_empty() {
            inject_agent_children(&mut self.messages, &self.agent_tools);
        }
        if !self.subagent_tool_results.is_empty() {
            attach_subagent_tool_results(&mut self.messages, &self.subagent_tool_results);
        }

        self.messages
    }
}

impl HistoryLoad {
    fn filtered(&mut self, entry: &Value, session_id: &str, is_subagent_file: bool) -> bool {
        let hidden_meta = is_strict_true(entry.get("isMeta"))
            && !(!is_subagent_file && is_relayed_task_result(entry));
        if hidden_meta
            && entry.get("type").and_then(Value::as_str) == Some("user")
            && !is_subagent_file
            && !is_strict_true(entry.get("isSidechain"))
            && let Some(synthesized) = synthesize_skill_loaded_from_user_entry(entry, session_id)
        {
            if !self.seen_uuids.contains(&synthesized.id) {
                self.seen_uuids.insert(synthesized.id.clone());
                self.messages.push(synthesized);
            }
            return true;
        }

        if hidden_meta
            || is_strict_true(entry.get("isCompactSummary"))
            || (is_subagent_file && is_strict_true(entry.get("isVisibleInTranscriptOnly")))
        {
            return true;
        }

        if is_subagent_file {
            collect_subagent_tool_results(entry, &mut self.subagent_tool_results);
            collect_subagent_assistant_blocks(
                entry,
                &mut self.agent_tools,
                Some(&self.agent_id_to_parent_tool_use_id),
            );
            return true;
        }

        false
    }
}

fn is_relayed_task_result(entry: &Value) -> bool {
    if entry["type"] != "user"
        || entry.pointer("/origin/kind").and_then(Value::as_str) != Some("unclassified")
    {
        return false;
    }
    let content = &entry["message"]["content"];
    if let Some(text) = content.as_str() {
        return mainframe_types::task_result::is_task_result([Some(text)]);
    }
    mainframe_types::task_result::is_task_result(
        content
            .as_array()
            .into_iter()
            .flatten()
            .map(|block| block["text"].as_str()),
    )
}

fn interruption_marker(entry: &Value) -> Option<&str> {
    if entry["type"] != "user" || entry["isSidechain"] == true {
        return None;
    }
    let marker = |text: Option<&str>| {
        text.is_some_and(|text| text.trim_start().starts_with('[') && is_interruption_marker(text))
    };
    let content = entry.pointer("/message/content")?;
    let interrupted = marker(content.as_str())
        || content.as_array().is_some_and(|blocks| {
            blocks.iter().any(|block| match block["type"].as_str() {
                Some("text") => marker(block["text"].as_str()),
                Some("tool_result") => {
                    js_truthy(block.get("is_error"))
                        && interruption_text(&block["content"]).is_some_and(is_interruption_marker)
                }
                _ => false,
            })
        });
    interrupted.then(|| entry["uuid"].as_str()).flatten()
}

impl HistoryLoad {
    fn stamp_cancelled(&mut self, session_id: &str, marker: &str) {
        let context = TranscriptPresentation {
            version: 1,
            provider: "claude".into(),
            turn_id: serde_json::json!([session_id, marker]).to_string(),
            parent_tool_use_id: None,
            phase: Some(PresentationPhase::Work),
            state: PresentationState::Cancelled,
            final_eligible: false,
            timing: None,
        };
        let value = serde_json::json!(context);
        for message in &mut self.messages[self.turn_start..] {
            if message.r#type == ChatMessageType::Assistant {
                message
                    .metadata
                    .get_or_insert_default()
                    .insert(PRESENTATION_CONTEXT_KEY.into(), value.clone());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn deferred_tool_timeout_keeps_turn_completed() {
        use serde_json::json;
        let mut history = HistoryLoad::default();
        for entry in [
            json!({"type":"user","uuid":"prompt","message":{"content":"Go"}}),
            json!({"type":"assistant","uuid":"work","message":{"id":"m1","content":[
                {"type":"tool_use","id":"call","name":"Deferred","input":{}}
            ]}}),
            json!({"type":"user","uuid":"timeout","toolDenialKind":"cancelled","message":{"content":[
                {"type":"tool_result","tool_use_id":"call","is_error":true,"content":"Timed out"}
            ]}}),
            json!({"type":"assistant","uuid":"answer","message":{"id":"m2","stop_reason":"end_turn","content":[
                {"type":"text","text":"Here is the answer."}
            ]}}),
        ] {
            history.entry(&entry, "chat", false);
        }
        let messages = history.finish();
        for id in ["m1", "m2"] {
            let message = messages.iter().find(|message| message.id == id).unwrap();
            assert!(
                message
                    .metadata
                    .as_ref()
                    .and_then(|meta| { meta.get(PRESENTATION_CONTEXT_KEY) })
                    .is_none()
            );
        }
    }

    #[test]
    fn history_restores_cancellation_across_steering() {
        use serde_json::json;
        for (block, marker) in [
            (
                json!({"type":"text","text":"partial"}),
                json!({"type":"text","text":"[Request interrupted by user]"}),
            ),
            (
                json!({"type":"tool_use","id":"call","name":"Bash","input":{"command":"sleep 60"}}),
                json!({"type":"tool_result","tool_use_id":"call","is_error":true,"content":"Interrupted by user"}),
            ),
        ] {
            let mut history = HistoryLoad::default();
            let interruption =
                json!({"type":"user","uuid":"interruption","message":{"content":[marker]}});
            for entry in [
                json!({"type":"assistant","uuid":"earlier","message":{"id":"m1","stop_reason":"end_turn","content":[{"type":"text","text":"Done"}]}}),
                json!({"type":"user","uuid":"prompt","message":{"content":"Go"}}),
                json!({"type":"assistant","uuid":"work","message":{"id":"m2","content":[block]}}),
                json!({"type":"user","uuid":"steer","message":{"content":"Focus here"}}),
                interruption,
                json!({"type":"assistant","uuid":"later","message":{"id":"m3","content":[{"type":"text","text":"Next"}]}}),
            ] {
                history.entry(&entry, "chat", false);
            }
            let messages = history.finish();
            let state = |id| {
                messages
                    .iter()
                    .find(|m| m.id == id)
                    .unwrap()
                    .metadata
                    .as_ref()
                    .and_then(|meta| meta.get(PRESENTATION_CONTEXT_KEY))
                    .map(|context| context["state"].clone())
            };
            assert_eq!(state("m1"), None);
            assert_eq!(state("m2"), Some(json!("cancelled")));
            assert_eq!(state("m3"), None);
        }
    }

    #[test]
    fn rejection_abort_is_omitted_from_history() {
        use serde_json::json;
        let mut history = HistoryLoad::default();
        history.entry(
            &json!({
                "type": "user", "uuid": "denial", "message": {"content": [{
                    "type": "tool_result", "tool_use_id": "edit", "is_error": true,
                    "content": "User denied permission"
                }]}
            }),
            "chat",
            false,
        );
        let result = |id| {
            json!({
                "type": "result", "uuid": id, "subtype": "error_during_execution", "is_error": true
            })
        };
        let interruption = json!({
            "type": "user", "uuid": "stop", "message": {"content": [{
                "type": "text", "text": "[Request interrupted by user for tool use]"
            }]}
        });
        history.entry(&interruption, "chat", false);
        history.entry(&result("abort"), "chat", false);
        assert!(history.messages.iter().all(|message| message.id != "abort"));
        history.entry(&result("crash"), "chat", false);
        assert!(history.messages.iter().any(|message| message.id == "crash"));
    }
}
