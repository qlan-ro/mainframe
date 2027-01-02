//! `chat_wait`: block until a chat is idle, waiting for permission, or ended.

use mainframe_types::orchestration::DelegatedTask;
use serde::Deserialize;
use serde_json::{Value, json};

use super::ToolDef;
use crate::calls::CallCtx;
use crate::errors::{ErrorCode, ToolError, cap_chars};
use crate::input::{
    Validate, check_id, check_timeout, id_schema, object_schema, parse_args, timeout_schema,
};
use crate::policy::{DEFAULT_WAIT_MS, LAST_TEXT_CAP, wait_slice};
use crate::ports::ChatView;
use crate::service::OrchestrationService;
use crate::state::{ChatState, last_assistant_text};
use crate::waiter::{WaitEnd, wait_for};

pub(super) fn definition() -> ToolDef {
    ToolDef {
        title: "Wait for a Mainframe chat",
        description: "Block until a chat is idle, waiting for a permission answer, or ended \
            (default: any of these), or until timeoutMs passes. Returns the chat's state, its \
            last assistant text, and any pending permission. A timeout never affects the chat. \
            Each call actually blocks for well under a minute regardless of timeoutMs: when the \
            caller's own budget is not yet used up, it returns early with stillWaiting true, \
            waitTimedOut false, and remainingMs set — call chat_wait again with timeoutMs: \
            remainingMs to keep waiting. waitTimedOut only becomes true once a call's own \
            (possibly reduced) timeoutMs is itself used up with nothing happening. A chat you \
            started or delegated to reports back on its own: end your turn, and don't call this in \
            a loop. Wait only when you can't go on without the answer. lastAssistantText is the \
            answer, so don't call chat_read after it. report is set for a chat that owes you one: \
            with a final status you have the outcome and no message follows; running or waiting \
            means it is still to come.",
        input_schema: object_schema(
            json!({
                "chatId": id_schema("The chat to wait on."),
                "until": {
                    "type": "array",
                    "items": { "enum": ["idle", "waiting_for_permission", "ended"] },
                    "minItems": 1,
                    "uniqueItems": true
                },
                "timeoutMs": timeout_schema("Default 600000 (10 minutes).")
            }),
            &["chatId"],
        ),
        read_only: true,
        destructive: false,
        idempotent: true,
    }
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum Until {
    Idle,
    WaitingForPermission,
    Ended,
}

impl Until {
    fn matches(self, state: ChatState) -> bool {
        match self {
            Self::Idle => state == ChatState::Idle,
            Self::WaitingForPermission => state == ChatState::WaitingForPermission,
            Self::Ended => matches!(state, ChatState::Ended | ChatState::Archived),
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Input {
    chat_id: String,
    until: Option<Vec<Until>>,
    timeout_ms: Option<u64>,
}

impl Validate for Input {
    fn validate(&self) -> Result<(), ToolError> {
        check_id("chatId", &self.chat_id)?;
        if self.until.as_ref().is_some_and(Vec::is_empty) {
            return Err(ToolError::invalid("until must name at least one state"));
        }
        check_timeout("timeoutMs", self.timeout_ms)
    }
}

pub(super) async fn run(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: Input = parse_args(args)?;
    let caller = svc.caller_chat(ctx).await?;
    if input.chat_id == caller.id {
        return Err(ToolError::new(
            ErrorCode::InvalidRequest,
            "A chat may not wait on itself.",
        ));
    }
    svc.target_chat(&input.chat_id, &caller).await?;
    let until = input
        .until
        .unwrap_or_else(|| vec![Until::Idle, Until::WaitingForPermission, Until::Ended]);
    let _slot = ctx.caller.begin_wait()?;
    let (capped, remaining_ms) = wait_slice(input.timeout_ms.unwrap_or(DEFAULT_WAIT_MS));
    let watched = [input.chat_id.clone()];
    let matches = |state| until.iter().any(|u| u.matches(state));
    let probe = || async {
        let chat = svc.port.chat(&input.chat_id).await.ok().flatten()?;
        let state = svc.state_of(&chat);
        matches(state).then_some((chat, state))
    };
    let (chat, state) = match wait_for(svc, ctx, capped, &watched, probe).await {
        WaitEnd::Matched(snapshot) => snapshot,
        WaitEnd::TimedOut => {
            let chat = svc.target_chat(&input.chat_id, &caller).await?;
            let state = svc.state_of(&chat);
            (chat, state)
        }
        WaitEnd::Cancelled => return Err(CallCtx::wait_cancelled()),
    };
    // Before the wait slot is released: a report is steered in once nobody waits.
    let report = svc.read_report(ctx, &chat.id, state).await?;
    Ok(result(svc, &chat, state, matches(state), remaining_ms, report).await)
}

async fn result(
    svc: &OrchestrationService,
    chat: &ChatView,
    state: ChatState,
    matched: bool,
    remaining_ms: u64,
    report: Option<DelegatedTask>,
) -> Value {
    let ended = report.as_ref().filter(|report| report.status.is_terminal());
    let read = ended.and_then(|report| report.summary.clone());
    let text = match read {
        Some(text) => text,
        None => {
            let messages = svc.port.messages(&chat.id).await;
            cap_chars(&last_assistant_text(&messages), LAST_TEXT_CAP)
        }
    };
    let still_waiting = !matched && remaining_ms > 0;
    json!({
        "chatId": chat.id,
        "state": state,
        "matched": matched.then_some(state),
        "waitTimedOut": !matched && !still_waiting,
        "stillWaiting": still_waiting,
        "remainingMs": still_waiting.then_some(remaining_ms),
        "lastAssistantText": (!text.is_empty()).then_some(text),
        "pendingPermission": chat.pending_permission.as_ref()
            .map(|p| json!({ "toolName": p.tool_name, "summary": p.summary })),
        "report": report.map(|r| json!({ "status": r.status, "error": r.error })),
    })
}

#[cfg(test)]
#[path = "chat_wait_tests.rs"]
mod tests;
