//! One read of a Claude transcript: each record in file order, turned into
//! messages, with the state that spans records (the turn in progress, prompt
//! groups, sub-agent tools and results, duplicate ids).

use super::*;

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
}
impl HistoryLoad {
    pub(super) fn entry(&mut self, entry: &Value, session_id: &str, is_subagent_file: bool) {
        if !is_subagent_file {
            self.observe_turn_boundary(entry, session_id);
        }
        if self.filtered(entry, session_id, is_subagent_file) {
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
        self.prompt_groups
            .observe(entry, session_id, self.turn_running);
        // A `result` ends the turn.
        self.turn_running &= entry.get("type").and_then(Value::as_str) != Some("result");
    }

    fn classify_turn_entry(&mut self, entry: &Value, message: &mut ChatMessage) {
        match entry.get("type").and_then(Value::as_str) {
            Some("attachment") if message.r#type == ChatMessageType::User => {
                if !self.turn_running
                    && let Some(meta) = &mut message.metadata
                {
                    meta.remove("steered");
                }
                self.turn_running = true;
            }
            Some("user") if message.r#type == ChatMessageType::User => {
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
        if is_strict_true(entry.get("isMeta"))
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

        if is_strict_true(entry.get("isMeta"))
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
