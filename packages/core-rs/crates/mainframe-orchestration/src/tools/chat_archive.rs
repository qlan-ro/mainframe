//! `chat_archive`: a bot puts the sessions whose work is over out of the list.

use std::collections::BTreeSet;
use std::sync::Arc;

use mainframe_types::chat::NO_PROJECT_ID;
use serde::Deserialize;
use serde_json::{Value, json};

use super::ToolDef;
use crate::calls::CallCtx;
use crate::errors::ToolError;
use crate::input::{Validate, check_id, id_schema, object_schema, parse_args};
use crate::ports::{BotKind, ChatView};
use crate::service::OrchestrationService;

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
            bot's are the ones it started. A session stays, with the reason in kept, while it or \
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
    let archives: Vec<_> = ids
        .into_iter()
        .map(|id| {
            let (svc, caller, chat_id) = (Arc::clone(svc), caller.clone(), id.clone());
            let archive = async move { archive(&svc, &caller, bot, &chat_id).await };
            (id, tokio::spawn(archive))
        })
        .collect();
    let (mut archived, mut kept) = (Vec::new(), Vec::new());
    for (id, archive) in archives {
        match archive
            .await
            .unwrap_or_else(|err| Err(ToolError::internal(err)))
        {
            Ok(()) => archived.push(id),
            Err(why) => kept.push(json!({ "chatId": id, "reason": why.message })),
        }
    }
    Ok(json!({ "archived": archived, "kept": kept }))
}

async fn archive(
    svc: &OrchestrationService,
    caller: &ChatView,
    bot: Option<BotKind>,
    chat_id: &str,
) -> Result<(), ToolError> {
    let chat = match svc.port.chat(chat_id).await? {
        Some(chat) if may_see(svc, caller, bot, &chat).await? => chat,
        _ => return Err(ToolError::invalid(format!("No chat {chat_id}."))),
    };
    if bot != Some(BotKind::Assistant) && !svc.creators(&chat).await?.contains(&caller.id) {
        return Err(ToolError::invalid(
            "You didn’t start this session. The project’s coordinator can archive it.",
        ));
    }
    Ok(svc.archive.archive_finished(&chat.id).await?)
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
