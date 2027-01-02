//! `chat_send`: message an existing chat now, after its turn, or into it.

use std::sync::Arc;

use mainframe_types::chat::ChatStatus;
use serde::Deserialize;
use serde_json::{Value, json};

use super::ToolDef;
use crate::calls::CallCtx;
use crate::errors::{ErrorCode, ToolError};
use crate::input::{
    Validate, check_id, check_text, id_schema, object_schema, parse_args, text_schema,
};
use crate::outbox::OutboxKind;
use crate::policy::check_ceiling;
use crate::ports::ChatView;
use crate::reports::reports_to;
use crate::service::OrchestrationService;
use crate::state::{AgentMessageKind, ChatState, derive_state, wrap_agent_message};

pub(super) fn definition() -> ToolDef {
    ToolDef {
        title: "Send to a Mainframe chat",
        description: "Send a message to another chat. auto (default) starts a turn when the chat \
            is idle and otherwise holds the message until its current turn ends. queue always \
            waits for the turn to end. steer hands the message over at once, past anything \
            queued: into the running turn at the next tool boundary, or as a new turn when none \
            runs. An archived session comes back to the list with the message and keeps its \
            conversation, so write to it again instead of starting another on the same subject. \
            The target's permission mode may not exceed the caller's. \
            A bot's conversation takes no messages from agents. reportBack true means the \
            answer arrives in this chat as a message, as for a chat you started: end your \
            turn. false means no answer comes here: tell the user, and read it with chat_read \
            when they ask.",
        input_schema: object_schema(
            json!({
                "chatId": id_schema("The chat to send to."),
                "message": text_schema("The message text."),
                "mode": { "enum": ["auto", "queue", "steer"], "description": "Default auto." }
            }),
            &["chatId", "message"],
        ),
        read_only: false,
        destructive: false,
        idempotent: false,
    }
}

#[derive(Debug, Clone, Copy, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum Mode {
    #[default]
    Auto,
    Queue,
    Steer,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Input {
    chat_id: String,
    message: String,
    #[serde(default)]
    mode: Mode,
}

impl Validate for Input {
    fn validate(&self) -> Result<(), ToolError> {
        check_id("chatId", &self.chat_id)?;
        check_text("message", &self.message)
    }
}

pub(super) async fn run(
    svc: &Arc<OrchestrationService>,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: Input = parse_args(args)?;
    let caller = svc.active_caller(ctx).await?;
    let mut target = sendable_target(svc, &input.chat_id, &caller).await?;
    let body = wrap_agent_message(&caller.id, AgentMessageKind::Send, &input.message);
    // Re-read right before dispatch: the user may have raised the target's
    // mode since the caller last looked.
    check_ceiling(&caller.privileges(), &target.privileges())?;
    if target.status == ChatStatus::Archived {
        svc.archive.restore(&target.id).await?;
        target = sendable_target(svc, &target.id, &caller).await?;
        check_ceiling(&caller.privileges(), &target.privileges())?;
        if target.status == ChatStatus::Archived {
            return Err(ToolError::internal(
                "a restored chat still reads as archived",
            ));
        }
    }
    // A stopped turn can be over before its event came: this message starts the next one.
    svc.settle_turn(&target.id).await;
    let state = svc.state_of(&target);
    let awaits_setup = svc.port.awaits_setup(&target.id).is_some();
    let (delivery, entry_id) = match (state, input.mode) {
        (_, Mode::Steer) if !awaits_setup => (steer(svc, &target, &body).await?, None),
        (ChatState::Idle, _) if !awaits_setup => {
            svc.port.send(&target.id, &body).await?;
            ("started", None)
        }
        _ => {
            svc.release(&target.id);
            let id = svc.outbox.push(
                &target.id,
                &caller.id,
                OutboxKind::Send,
                body,
                &input.message,
            );
            svc.flush_after_setup(&target.id);
            ("queued", Some(id))
        }
    };
    let report_back = reports_to(&target, &caller) && svc.expect_report(&caller, &target).await;
    let after = svc.reread(target).await;
    Ok(json!({
        "chatId": after.id,
        "delivery": delivery,
        "outboxEntryId": entry_id,
        "state": svc.state_of(&after),
        "reportBack": report_back,
    }))
}

/// The target must exist in scope of the caller (its own project, or its
/// own lineage — `OrchestrationService::in_scope`), be agent-addressable,
/// and not ended; an archived one is restored by the send. Side, temporary,
/// and automation chats exist but are not sendable (`chat_not_sendable`, not
/// `chat_not_found`: the spec's send table names these explicitly), and
/// neither is a bot's conversation, which only its people and approved
/// handoffs may drive. An out-of-scope chat, like an unknown id, reads as not
/// found, so a caller cannot learn it exists.
async fn sendable_target(
    svc: &OrchestrationService,
    chat_id: &str,
    caller: &ChatView,
) -> Result<ChatView, ToolError> {
    let target = match svc.port.chat(chat_id).await? {
        Some(chat) if svc.in_scope(caller, &chat).await? => chat,
        _ => {
            return Err(ToolError::new(
                ErrorCode::ChatNotFound,
                format!("No chat {chat_id}."),
            ));
        }
    };
    let refusal = if !target.is_agent_addressable() {
        "Side chats, temporary chats, and automation chats take no agent messages."
    } else if target.status == ChatStatus::Ended {
        "The chat has ended."
    } else {
        svc.refuse_bot_target(&target.id).await?;
        return Ok(target);
    };
    Err(ToolError::new(ErrorCode::ChatNotSendable, refusal))
}

/// The delivery to report: held messages alone make a chat read as working,
/// so a chat without a turn is told by the chat itself.
async fn steer(
    svc: &OrchestrationService,
    target: &ChatView,
    body: &str,
) -> Result<&'static str, ToolError> {
    if derive_state(target, false) == ChatState::Idle {
        let queued = svc.port.steer(&target.id, body).await?;
        return Ok(if queued { "queued" } else { "started" });
    }
    let steerable = svc
        .port
        .adapters()
        .await
        .iter()
        .any(|a| a.id == target.adapter_id && a.steer);
    if !steerable {
        return Err(ToolError::new(
            ErrorCode::NotSteerable,
            format!(
                "Adapter {} cannot steer a running turn; use queue.",
                target.adapter_id
            ),
        ));
    }
    let queued = svc.port.steer(&target.id, body).await?;
    Ok(if queued { "queued" } else { "steered" })
}

#[cfg(test)]
#[path = "chat_send_tests.rs"]
mod tests;
