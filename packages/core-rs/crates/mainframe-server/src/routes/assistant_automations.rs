//! The automations a chat's assistant proposed, and the person's one decision on each. Accepting
//! carries the proposal out through the automations engine, unless the automation changed since.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use mainframe_automations::domain::AutomationCreateInput;
use mainframe_automations::{AutomationSummary, AutomationsEngine};
use mainframe_db::assistant_automations as store;
use mainframe_types::automation::{
    AutomationProposal, AutomationProposalAction as Action, AutomationProposalStatus as Status,
};
use serde::Serialize;

use super::automations::{delete_with_chats, engine, engine_error, unavailable};
use crate::ctx::AppCtx;
use crate::orchestration_deps::DECIDING;
use crate::respond::{ApiError, ok};

const REMOVED: &str = "This project was removed.";
const CHANGED: &str = "This automation has changed since. Ask for it again.";

/// The proposal with what its card shows of the automation now.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Shown {
    #[serde(flatten)]
    proposal: AutomationProposal,
    /// It waits, but the automation it was made for has changed or is gone.
    changed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    automation: Option<AutomationSummary>,
    /// The name of the project it runs in.
    #[serde(skip_serializing_if = "Option::is_none")]
    project: Option<String>,
}

fn refused(error: impl Into<ApiError>) -> Response {
    error.into().into_response()
}

fn conflict(text: &str) -> Response {
    refused(ApiError::new(axum::http::StatusCode::CONFLICT, text))
}

fn is_changed(proposal: &AutomationProposal, automation: Option<&AutomationSummary>) -> bool {
    proposal.action != Action::Create && automation.map(|a| a.updated_at) != proposal.base
}

async fn show(
    ctx: &AppCtx,
    engine: &AutomationsEngine,
    proposal: AutomationProposal,
) -> Result<Shown, Response> {
    let automation = engine.get(&proposal.automation_id).await;
    let automation = automation.map_err(engine_error)?;
    let proposed = || proposal.input.as_ref()?.get("projectId")?.as_str();
    let project = automation.as_ref().and_then(|a| a.project_id.clone());
    let project = project.or_else(|| proposed().map(str::to_owned));
    let project = match project {
        Some(id) => ctx.core.db.call(move |db| db.projects.get(&id)).await,
        None => Ok(None),
    };
    Ok(Shown {
        changed: proposal.status == Status::Pending && is_changed(&proposal, automation.as_ref()),
        project: project.map_err(refused)?.map(|project| project.name),
        proposal,
        automation,
    })
}

async fn list(State(ctx): State<Arc<AppCtx>>, Path(chat): Path<String>) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    let found = ctx
        .core
        .db
        .call(move |db| store::list(db.connection(), &chat));
    let proposals = match found.await {
        Ok(found) => found,
        Err(error) => return refused(error),
    };
    let mut shown = Vec::with_capacity(proposals.len());
    for proposal in proposals {
        match show(&ctx, engine, proposal).await {
            Ok(row) => shown.push(row),
            Err(response) => return response,
        }
    }
    ok(shown)
}

async fn find(ctx: &AppCtx, chat: &str, id: &str) -> Result<AutomationProposal, Response> {
    let (chat, id) = (chat.to_owned(), id.to_owned());
    let found = ctx
        .core
        .db
        .call(move |db| store::find(db.connection(), &chat, &id));
    let found = found.await.map_err(refused)?;
    found.ok_or_else(|| refused(ApiError::NotFound("Proposal not found".into())))
}

fn settled(status: Status) -> Response {
    conflict(match status {
        Status::Withdrawn => "A newer suggestion replaced this one.",
        Status::Declined => "This suggestion was declined.",
        Status::Accepted => "This suggestion was already accepted.",
        Status::Pending => "This suggestion is still waiting. Try again.",
    })
}

/// Settles the proposal, tells the other windows and answers with its card.
async fn settle(
    ctx: &AppCtx,
    engine: &AutomationsEngine,
    chat: String,
    id: String,
    status: Status,
) -> Result<Response, Response> {
    let (key, proposal) = (chat.clone(), id.clone());
    let decided = ctx
        .core
        .db
        .call(move |db| store::decide(db.connection(), &key, &proposal, status));
    let decided = decided.await.map_err(refused)?;
    let proposal = find(ctx, &chat, &id).await?;
    if !decided {
        return Err(settled(proposal.status));
    }
    ctx.chat.chat_manager.emit_chat_updated(&chat);
    Ok(ok(show(ctx, engine, proposal).await?))
}

async fn carry_out(
    ctx: &AppCtx,
    engine: &AutomationsEngine,
    chat: &str,
    proposal: &AutomationProposal,
) -> Result<(), Response> {
    let id = &proposal.automation_id;
    let input = || -> Result<AutomationCreateInput, Response> {
        let input = proposal.input.clone().unwrap_or_default();
        serde_json::from_value(input)
            .map_err(|error| refused(ApiError::internal("stored automation proposal", error)))
    };
    let done = match proposal.action {
        Action::Create => {
            let key = chat.to_owned();
            let assistant = ctx
                .core
                .db
                .call(move |db| store::assistant_of(db.connection(), &key));
            let assistant = assistant.await.map_err(refused)?;
            let assistant = assistant
                .ok_or_else(|| conflict("This assistant was replaced. Ask the new one."))?;
            let input = input()?;
            let project = input.project_id.clone().unwrap_or_default();
            let project = ctx.core.db.call(move |db| db.projects.get(&project)).await;
            if project.map_err(refused)?.is_none() {
                return Err(conflict(REMOVED));
            }
            engine.create_for(id, &assistant, input).await
        }
        Action::Change => engine
            .update(
                id,
                proposal.base.ok_or_else(|| conflict(CHANGED))?,
                input()?,
            )
            .await
            .map(drop),
        Action::TurnOn => engine.set_enabled(id, true).await.map(drop),
        Action::TurnOff => engine.set_enabled(id, false).await.map(drop),
        Action::Delete => delete_with_chats(ctx, engine, id).await,
    };
    done.map_err(engine_error)
}

async fn accept(ctx: &AppCtx, chat: String, id: String) -> Result<Response, Response> {
    let engine = engine(ctx).ok_or_else(unavailable)?;
    let _guard = DECIDING.lock().await;
    let proposal = find(ctx, &chat, &id).await?;
    if proposal.status != Status::Pending {
        return Err(settled(proposal.status));
    }
    let automation = engine.get(&proposal.automation_id).await;
    if is_changed(&proposal, automation.map_err(engine_error)?.as_ref()) {
        return Err(conflict(CHANGED));
    }
    carry_out(ctx, engine, &chat, &proposal).await?;
    settle(ctx, engine, chat, id, Status::Accepted).await
}

async fn decline(ctx: &AppCtx, chat: String, id: String) -> Result<Response, Response> {
    let engine = engine(ctx).ok_or_else(unavailable)?;
    let _guard = DECIDING.lock().await;
    let proposal = find(ctx, &chat, &id).await?;
    match proposal.status {
        Status::Pending => {
            // A crash inside Create can leave the automation without the decision.
            let made = engine.get(&proposal.automation_id).await;
            let made = made.map_err(engine_error)?.is_some();
            let status = match proposal.action {
                Action::Create if made => Status::Accepted,
                _ => Status::Declined,
            };
            settle(ctx, engine, chat, id, status).await
        }
        Status::Declined => Ok(ok(show(ctx, engine, proposal).await?)),
        status => Err(settled(status)),
    }
}

type Key = Path<(String, String)>;

pub(crate) fn router() -> Router<Arc<AppCtx>> {
    let at = "/api/chats/{id}/automation-proposals";
    Router::new()
        .route(at, get(list))
        .route(
            &format!("{at}/{{proposal}}/accept"),
            post(
                |State(ctx): State<Arc<AppCtx>>, Path((chat, id)): Key| async move {
                    accept(&ctx, chat, id)
                        .await
                        .unwrap_or_else(|refusal| refusal)
                },
            ),
        )
        .route(
            &format!("{at}/{{proposal}}/decline"),
            post(
                |State(ctx): State<Arc<AppCtx>>, Path((chat, id)): Key| async move {
                    decline(&ctx, chat, id)
                        .await
                        .unwrap_or_else(|refusal| refusal)
                },
            ),
        )
}
