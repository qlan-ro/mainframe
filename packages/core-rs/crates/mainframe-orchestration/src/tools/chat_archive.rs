//! `chat_archive`: a bot puts the sessions whose work is over out of the list.

use std::collections::BTreeSet;
use std::sync::Arc;

use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::orchestration::TaskDelivery;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::task::JoinHandle;

use super::ToolDef;
use crate::calls::CallCtx;
use crate::errors::{PortError, ToolError};
use crate::input::{Validate, check_id, id_schema, object_schema, parse_args};
use crate::ports::{BotKind, ChatView};
use crate::service::OrchestrationService;
use crate::state::ChatState;

const MAX_CHATS: usize = 10;

pub(super) fn definition() -> ToolDef {
    ToolDef {
        title: "Archive finished sessions",
        description: "Take sessions out of the user's list once nothing is left to do in them: \
            the pull request is merged or closed, the app is installed, the report was used. \
            Check for such sessions when you finish a piece of work, and don't ask first. Nothing \
            is deleted: the conversation and the worktree stay, and chat_send brings a session of \
            your project, or one you started, back. Only sessions an agent started can go: a \
            coordinator's are its project's, the personal assistant's are everyone's, another \
            bot's are the ones it started. A result you haven't received yet comes back in \
            results, and counts as received. A session stays, with the reason in kept, while it or \
            its app runs, it waits for an answer, still owes a result or has an open pull \
            request, and when the user started or pinned it. Leave those and don't retry. After a week without activity they are archived by themselves.",
        input_schema: object_schema(
            json!({
                "chatIds": {
                    "type": "array", "items": id_schema("A session to archive."),
                    "minItems": 1, "maxItems": MAX_CHATS
                }
            }),
            &["chatIds"],
        ),
        read_only: false,
        destructive: false,
        idempotent: true,
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Input {
    chat_ids: Vec<String>,
}

impl Validate for Input {
    fn validate(&self) -> Result<(), ToolError> {
        if self.chat_ids.is_empty() || self.chat_ids.len() > MAX_CHATS {
            return Err(ToolError::invalid(format!(
                "chatIds must name 1 to {MAX_CHATS} sessions"
            )));
        }
        self.chat_ids
            .iter()
            .try_for_each(|id| check_id("chatIds", id))
    }
}

pub(super) async fn run(
    svc: &Arc<OrchestrationService>,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: Input = parse_args(args)?;
    let caller = svc.active_caller(ctx).await?;
    let bot = svc.move_requests.bot_kind(&caller.id).await?;
    let ids: BTreeSet<String> = input.chat_ids.into_iter().collect();
    // A task each: one slow check doesn't hold up the rest, and a dropped call cuts no archive short.
    let mut checks = Vec::new();
    for id in ids {
        let check = in_care(svc, &caller, bot, &id).await.map(|chat| {
            let (svc, chat_id) = (Arc::clone(svc), chat.id.clone());
            let check = async move { svc.archive.closed_prs(&chat_id).await };
            (chat, tokio::spawn(check))
        });
        checks.push((id, check));
    }
    let mut checked = Vec::new();
    for (id, check) in checks {
        checked.push((id, finish(check).await));
    }
    // Only now: a call dropped after a result is taken loses that result.
    let (mut archives, mut results) = (Vec::new(), Vec::new());
    for (id, checked) in checked {
        let archive = match checked {
            Ok((chat, closed)) => take_result(svc, ctx, &chat.id).await.map(|result| {
                results.extend(result);
                let svc = Arc::clone(svc);
                let archive = async move { svc.archive.archive_finished(&chat.id, &closed).await };
                ((), tokio::spawn(archive))
            }),
            Err(why) => Err(why),
        };
        archives.push((id, archive));
    }
    let (mut archived, mut kept) = (Vec::new(), Vec::new());
    for (id, archive) in archives {
        match finish(archive).await {
            Ok(_) => archived.push(id),
            Err(why) => kept.push(json!({ "chatId": id, "reason": why.message })),
        }
    }
    Ok(json!({ "archived": archived, "kept": kept, "results": results }))
}

async fn finish<C, T>(
    step: Result<(C, JoinHandle<Result<T, PortError>>), ToolError>,
) -> Result<(C, T), ToolError> {
    let (chat, running) = step?;
    Ok((chat, running.await.map_err(ToolError::internal)??))
}

/// Hands over what a session still owes the bot. A result steered into this turn counts as
/// received only once the turn ends, which would keep every session it just reported on.
async fn take_result(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    chat_id: &str,
) -> Result<Option<Value>, ToolError> {
    let Some(chat) = svc.port.chat(chat_id).await? else {
        return Ok(None);
    };
    let state = svc.state_of(&chat);
    if state != ChatState::Idle {
        return Ok(None);
    }
    let report = svc.read_report(ctx, &chat.id, state).await?;
    let read = report.filter(|report| report.delivery == TaskDelivery::Acknowledged);
    Ok(read.map(|report| {
        json!({
            "chatId": chat.id,
            "status": report.status,
            "summary": report.summary,
            "error": report.error,
        })
    }))
}

async fn in_care(
    svc: &OrchestrationService,
    caller: &ChatView,
    bot: Option<BotKind>,
    chat_id: &str,
) -> Result<ChatView, ToolError> {
    let chat = match svc.port.chat(chat_id).await? {
        Some(chat) if may_see(svc, caller, bot, &chat).await? => chat,
        _ => return Err(ToolError::invalid(format!("No chat {chat_id}."))),
    };
    if bot != Some(BotKind::Assistant) && !svc.creators(&chat).await?.contains(&caller.id) {
        return Err(ToolError::invalid(
            "You didn’t start this session. The project’s coordinator can archive it.",
        ));
    }
    Ok(chat)
}

/// The personal assistant looks after the sessions of every project.
async fn may_see(
    svc: &OrchestrationService,
    caller: &ChatView,
    bot: Option<BotKind>,
    chat: &ChatView,
) -> Result<bool, ToolError> {
    let personal = bot == Some(BotKind::Assistant) && caller.project_id == NO_PROJECT_ID;
    Ok(personal || svc.in_scope(caller, chat).await?)
}

#[cfg(test)]
#[path = "chat_archive_tests.rs"]
mod tests;
