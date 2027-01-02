//! `result_show`: an assistant shows the result of a session in the form that
//! fits: before and after pictures, ranked findings or a chart. The transcript
//! draws it from the call's own input. Only what the daemon adds is in the
//! result: the ids of the pictures it copied, and the folder the paths are in.

use serde_json::{Value, json};

use super::ToolDef;
use crate::calls::CallCtx;
use crate::errors::{PortError, ToolError};
use crate::input::{object_schema, parse_args};
use crate::ports::{ChatView, PictureRequest};
use crate::service::OrchestrationService;

mod input;
use input::{Input, properties};

pub(super) fn definition() -> ToolDef {
    ToolDef {
        title: "Show a result",
        description: "Show the user a result in this conversation, drawn by the app under your \
            reply. kind=change: before and after pictures of a UI change (before, after, prUrl). \
            kind=findings: the findings of a review or an audit as one table, worst first, with \
            links to the code (findings). kind=chart: numbers over time (title, style, points, \
            table). Set chatId to the session that did the work. Pictures must be saved inside \
            its working folder, not in a temporary folder outside it. They are copied, so they \
            stay when the folder is deleted. Once this call succeeds, delete the ones you made for \
            it, unless something else still needs them, such as a pull request. Never delete a \
            picture that was already there. When you make a visible change, take both \
            pictures the same way and leave them uncommitted. When you hand one off, ask for that \
            and for the paths in the brief. Say what the result means in your reply without repeating it. Answer in plain text \
            when a sentence is enough.",
        input_schema: object_schema(properties(), &["kind"]),
        read_only: false,
        destructive: false,
        idempotent: false,
    }
}

/// The session the result is from, which the caller has to be able to reach.
async fn source(
    svc: &OrchestrationService,
    caller: &ChatView,
    chat_id: Option<&str>,
) -> Result<ChatView, ToolError> {
    match chat_id {
        Some(id) if id != caller.id => svc.target_chat(id, caller).await,
        _ => Ok(caller.clone()),
    }
}

pub(super) async fn run(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: Input = parse_args(args)?;
    let caller = svc.active_caller(ctx).await?;
    match input {
        Input::Change {
            chat_id,
            before,
            after,
            ..
        } => {
            let source = source(svc, &caller, chat_id.as_deref()).await?;
            let request = PictureRequest {
                chat_id: caller.id.clone(),
                source_project_id: source.project_id,
                source_chat_id: source.id,
                paths: vec![before, after],
            };
            let kept = svc.session_files.keep_pictures(request).await?;
            let [before, after] = kept.as_slice() else {
                return Err(ToolError::internal("two pictures in, not two out"));
            };
            // The chat is named because a fork of it shows the same call.
            Ok(json!({
                "shown": "change",
                "pictures": { "chatId": caller.id, "before": before, "after": after },
            }))
        }
        Input::Findings { chat_id, .. } => {
            let source = source(svc, &caller, chat_id.as_deref()).await?;
            // Without the folder only the links are lost.
            let folder = match svc.session_files.folder(source.project_id, source.id).await {
                Ok(folder) => Some(folder),
                Err(PortError::Public(_)) => None,
                Err(error) => return Err(error.into()),
            };
            Ok(json!({ "shown": "findings", "folder": folder }))
        }
        Input::Chart { chat_id, .. } => {
            source(svc, &caller, chat_id.as_deref()).await?;
            Ok(json!({ "shown": "chart" }))
        }
    }
}

#[cfg(test)]
#[path = "result_show_tests.rs"]
mod tests;
