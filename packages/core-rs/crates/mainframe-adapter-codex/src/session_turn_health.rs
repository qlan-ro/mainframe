use super::*;

impl CodexSession {
    pub(super) fn stalled_at(&self, now_ms: i64) -> bool {
        self.silent_for(now_ms, 600_000)
    }

    pub(super) fn silent_for(&self, now_ms: i64, threshold_ms: i64) -> bool {
        let state = self.state.lock_recover();
        (state.preparing_send || state.current_turn_id.is_some() || state.turn_start_pending)
            && !state
                .background_tasks
                .as_ref()
                .is_some_and(|tracker| !tracker.list_live(&state.mainframe_chat_id).is_empty())
            && state.running_tools.is_empty()
            && state.busy_children.is_empty()
            && now_ms.saturating_sub(
                state
                    .last_provider_activity_ms
                    .max(self.last_activity_ms.load(Ordering::SeqCst)),
            ) >= threshold_ms
    }
}

pub(super) fn observe_running_tools(method: &str, params: &Value, state: &mut CodexSessionState) {
    if !matches!(method, "item/started" | "item/completed") {
        return;
    }
    let (Some(thread), Some(turn), Some(id)) = (
        params.get("threadId").and_then(Value::as_str),
        params.get("turnId").and_then(Value::as_str),
        params.pointer("/item/id").and_then(Value::as_str),
    ) else {
        return;
    };
    if state.thread_id.as_deref() != Some(thread) || state.current_turn_id.as_deref() != Some(turn)
    {
        return;
    }
    let key = (turn.to_owned(), id.to_owned());
    if method == "item/completed" {
        state.running_tools.remove(&key);
    } else if matches!(
        params.pointer("/item/type").and_then(Value::as_str),
        Some(
            "commandExecution"
                | "mcpToolCall"
                | "dynamicToolCall"
                | "collabAgentToolCall"
                | "fileChange"
                | "webSearch"
                | "imageGeneration"
                | "sleep"
        )
    ) {
        state.running_tools.insert(key);
    }
}
