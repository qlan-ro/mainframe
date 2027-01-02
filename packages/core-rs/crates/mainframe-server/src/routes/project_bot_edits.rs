//! Edits to one of a project's private bots, its removal, the project's one
//! delegation setting, and the replacement of its coordinator.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::{post, put};
use mainframe_chat::chat_manager::ArchiveError;
use mainframe_db::orchestration::chats_awaiting_decision;
use mainframe_db::{BotRemoval, BotSettingsSave, CoordinatorReplace, DatabaseManager, DbError};
use mainframe_types::bot_face::BotFaceUpdate;
use mainframe_types::project_bots::{
    BotEditUpdate, COORDINATOR_NAME, CoordinatorReplacement, DelegationUpdate, ProjectBot,
};

use super::project_bot_chats::{lock_conversation, open_conversation, provider};
use super::project_bot_skills::{normalize, require_available};
use super::project_bots::{
    check_name, check_text, name_taken, require_adapter, require_bot, require_place,
};
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};
use crate::routes::body::RequestJson;

/// The longest name Cloud publishes to a project's members.
const MAX_COORDINATOR_NAME: usize = 200;

fn saved(outcome: BotSettingsSave) -> Result<Response, ApiError> {
    match outcome {
        BotSettingsSave::NameTaken { name, holder } => Err(name_taken(&name, holder)),
        BotSettingsSave::Saved(bot) => Ok(ok(bot)),
        BotSettingsSave::Stale(bot) => Err(ApiError::Conflict(format!(
            "{}'s settings changed since you opened them. Reopen them to see the current ones.",
            bot.name
        ))),
        BotSettingsSave::Missing => Err(ApiError::NotFound("Bot not found".into())),
    }
}

fn check_edit(ctx: &AppCtx, bot: &ProjectBot, update: &BotEditUpdate) -> Result<(), ApiError> {
    let next = &update.next;
    check_text(&next.instructions, "instructions")?;
    check_text(&next.memory, "memory")?;
    if bot.coordinator && next.name != bot.name {
        return Err(ApiError::BadRequest(
            "Replace the coordinator to give it another name.".into(),
        ));
    }
    if bot.coordinator && next.instructions != update.previous.instructions {
        return Err(ApiError::BadRequest(
            "The coordinator follows the project instructions. Edit those instead.".into(),
        ));
    }
    if !ctx.core.personal_worker && !next.memory.trim().is_empty() {
        return Err(ApiError::BadRequest(
            "A bot’s memory stays on your own workers. Clear it to save here.".into(),
        ));
    }
    Ok(())
}

async fn edit(
    State(ctx): State<Arc<AppCtx>>,
    Path((project_id, bot_id)): Path<(String, String)>,
    body: RequestJson<BotEditUpdate>,
) -> Result<Response, ApiError> {
    let mut update = body.0?;
    let project = require_place(&ctx, &project_id).await?;
    let bot = require_bot(&ctx, &project.id, &bot_id).await?;
    if !bot.coordinator {
        update.next.name = check_name(&update.next.name)?;
    }
    check_edit(&ctx, &bot, &update)?;
    update.next.skills = normalize(update.next.skills)?;
    let mut added = update.next.skills.clone();
    added.retain(|skill| !bot.skills.contains(skill));
    if !added.is_empty() {
        let (adapter_id, _) = provider(&ctx, &bot, None, None).await?;
        require_available(&ctx, project.path, &adapter_id, &added).await?;
    }
    let id = project.id;
    let name = update.next.name.clone();
    let outcome = ctx
        .core
        .db
        .call(move |db| db.project_bots.save_bot_edit(&id, &bot_id, &update))
        .await?;
    if name != bot.name && matches!(outcome, BotSettingsSave::Saved(_)) {
        rename_conversation(&ctx, bot, &name).await?;
    }
    saved(outcome)
}

/// A conversation follows its bot's name until the person names it.
async fn rename_conversation(ctx: &AppCtx, bot: ProjectBot, name: &str) -> Result<(), ApiError> {
    let chat = ctx
        .core
        .db
        .call(move |db| db.project_bots.conversation_named(&bot.id, &bot.name))
        .await?;
    if let Some(chat_id) = chat
        && let Err(error) = ctx.chat.chat_manager.rename_chat(&chat_id, name)
    {
        tracing::warn!(chat_id, %error, "renaming a bot chat failed");
    }
    Ok(())
}

async fn remove(
    State(ctx): State<Arc<AppCtx>>,
    Path((project_id, bot_id)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    let id = require_place(&ctx, &project_id).await?.id;
    let _opening = lock_conversation(&ctx, &bot_id).await;
    let (removal, settled) = removing(&ctx, move |db| {
        let mut waited = chats_awaiting_decision(db.connection())?;
        let removal = db.project_bots.remove_bot(&id, &bot_id)?;
        let waiting = chats_awaiting_decision(db.connection())?;
        waited.retain(|chat| !waiting.contains(chat));
        Ok((removal, waited))
    })
    .await?;
    for chat in settled {
        ctx.chat.chat_manager.emit_chat_updated(&chat);
    }
    match removal {
        BotRemoval::Removed(bot) => Ok(ok(*bot)),
        BotRemoval::Coordinator => Err(ApiError::BadRequest(
            "A project needs a coordinator. Replace it instead.".into(),
        )),
        BotRemoval::Missing => Err(ApiError::NotFound("Bot not found".into())),
    }
}

/// Stores a removal that no credential request or approval can overlap. It
/// runs in its own task, so a caller that hangs up cannot let one in.
async fn removing<T: Send + 'static>(
    ctx: &AppCtx,
    removal: impl FnOnce(&DatabaseManager) -> Result<T, DbError> + Send + 'static,
) -> Result<T, ApiError> {
    let (db, credentials) = (ctx.core.db.clone(), ctx.services.credentials.clone());
    let task = tokio::spawn(async move {
        let stored = db.call(removal);
        match credentials {
            Some(credentials) => credentials.while_removing(stored).await,
            None => stored.await,
        }
    });
    let stored = task
        .await
        .map_err(|err| ApiError::internal("bot removal", err))?;
    Ok(stored?)
}

async fn set_face(
    State(ctx): State<Arc<AppCtx>>,
    Path((project_id, bot_id)): Path<(String, String)>,
    body: RequestJson<BotFaceUpdate>,
) -> Result<Response, ApiError> {
    let face = body.0?.face;
    require_bot(&ctx, &project_id, &bot_id).await?;
    let saved = ctx
        .core
        .db
        .call(move |db| db.project_bots.set_face(&project_id, &bot_id, face))
        .await?;
    saved
        .map(ok)
        .ok_or_else(|| ApiError::NotFound("Bot not found".into()))
}

async fn set_delegation(
    State(ctx): State<Arc<AppCtx>>,
    Path(project_id): Path<String>,
    body: RequestJson<DelegationUpdate>,
) -> Result<Response, ApiError> {
    let update = body.0?;
    let id = ctx.require_project(&project_id).await?.id;
    let outcome = ctx
        .core
        .db
        .call(move |db| db.project_bots.save_delegation(&id, update))
        .await?;
    saved(outcome)
}

fn check_replacement(ctx: &AppCtx, next: &mut CoordinatorReplacement) -> Result<(), ApiError> {
    next.name = next.name.trim().to_owned();
    if next.name.is_empty() || next.name.chars().count() > MAX_COORDINATOR_NAME {
        return Err(ApiError::BadRequest(format!(
            "A coordinator needs a name of 1 to {MAX_COORDINATOR_NAME} characters"
        )));
    }
    let given = |text: Option<String>| text.filter(|text| !text.trim().is_empty());
    next.model = given(next.model.take());
    next.adapter_id = given(next.adapter_id.take());
    next.adapter_id
        .as_deref()
        .map_or(Ok(()), |id| require_adapter(ctx, id))
}

fn already_replaced(name: &str) -> ApiError {
    let who = if name == COORDINATOR_NAME {
        "This project already has a new coordinator".to_owned()
    } else {
        format!("{name} is already this project's coordinator")
    };
    ApiError::Conflict(format!("{who}. Reload the project and try again."))
}

/// Archives the old coordinator's conversation and opens the new one's. A
/// repeated request finishes whatever the first one left undone.
async fn replace_coordinator(
    State(ctx): State<Arc<AppCtx>>,
    Path(project_id): Path<String>,
    body: RequestJson<CoordinatorReplacement>,
) -> Result<Response, ApiError> {
    let mut next = body.0?;
    check_replacement(&ctx, &mut next)?;
    let id = ctx.require_project(&project_id).await?.id;
    let _opening = lock_conversation(&ctx, &next.previous_id).await;
    let replace = |closing| {
        let (project, next) = (id.clone(), next.clone());
        removing(&ctx, move |db| {
            let _closing = closing;
            db.project_bots.replace_coordinator(&project, &next)
        })
    };
    let mut replaced = replace(None).await?;
    if let CoordinatorReplace::NeedsArchive(chat_id) = replaced {
        let closing = ctx
            .chat
            .chat_manager
            .archive_for_replacement(&chat_id)
            .await?;
        replaced = replace(Some(closing)).await?;
    }
    let mut coordinator = match replaced {
        CoordinatorReplace::Replaced(coordinator) => coordinator,
        CoordinatorReplace::Stale(current) => return Err(already_replaced(&current.name)),
        CoordinatorReplace::NeedsArchive(_) => return Err(ArchiveError::Changed.into()),
    };
    if coordinator.chat_id.is_none() {
        let chat = open_conversation(&ctx, &coordinator, None, None).await?;
        coordinator.chat_id = Some(chat.id);
    }
    Ok(ok(coordinator))
}

pub(super) fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route(
            "/api/projects/{project_id}/bots/delegation",
            put(set_delegation),
        )
        .route(
            "/api/projects/{project_id}/bots/coordinator",
            post(replace_coordinator),
        )
        .route(
            "/api/projects/{project_id}/bots/{bot_id}",
            put(edit).delete(remove),
        )
        .route(
            "/api/projects/{project_id}/bots/{bot_id}/face",
            put(set_face),
        )
}
