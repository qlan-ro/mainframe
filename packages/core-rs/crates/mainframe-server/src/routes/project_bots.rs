//! `/api/projects/{projectId}/bots`: the project's private bot directory,
//! new specialists and the instructions their turns follow. `NO_PROJECT_ID` in
//! place of a project is the owner's personal assistant and bots without a project.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::{get, put};
use serde::Deserialize;

use mainframe_db::{BotCreate, InstructionsSave, NameHolder};
use mainframe_types::bot_face::BotFace;
use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::project_bots::{BotDelegation, NewProjectBot, ProjectBot};

use crate::ctx::AppCtx;
use crate::default_adapter::default_adapter;
use crate::respond::{ApiError, ok};
use crate::routes::body::RequestJson;

const MAX_NAME: usize = 64;
const MAX_TEXT: usize = 20_000;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateBotBody {
    name: String,
    instructions: String,
    adapter_id: String,
    model: Option<String>,
    #[serde(default)]
    skills: Vec<String>,
    #[serde(default)]
    delegation: BotDelegation,
    face: Option<BotFace>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct InstructionsBody {
    revision: i64,
    project_instructions: String,
    my_instructions: String,
}

fn invalid(message: &str) -> ApiError {
    ApiError::new(StatusCode::BAD_REQUEST, message)
}

pub(super) fn check_text(text: &str, field: &str) -> Result<(), ApiError> {
    if text.chars().count() > MAX_TEXT {
        return Err(invalid(&format!("{field} is too long")));
    }
    Ok(())
}

pub(super) fn require_adapter(ctx: &AppCtx, adapter_id: &str) -> Result<(), ApiError> {
    match ctx.core.adapter_registry.get(adapter_id) {
        Some(_) => Ok(()),
        None => Err(invalid(&format!("Unknown provider: {adapter_id}"))),
    }
}

/// The provider a new chat runs on: `picked`, or [`default_adapter`].
pub(super) async fn adapter_or_default(
    ctx: &AppCtx,
    picked: Option<String>,
) -> Result<String, ApiError> {
    let adapter_id = match picked.filter(|id| !id.is_empty()) {
        Some(id) => id,
        None => default_adapter(&ctx.core.db, &ctx.core.adapter_registry).await?,
    };
    require_adapter(ctx, &adapter_id)?;
    Ok(adapter_id)
}

/// A project, or what a personal worker keeps for no project.
pub(super) struct Place {
    pub id: String,
    /// Where its skills are looked up.
    pub path: String,
}

pub(super) async fn require_place(ctx: &AppCtx, project_id: &str) -> Result<Place, ApiError> {
    if project_id == NO_PROJECT_ID && ctx.core.personal_worker {
        return Ok(Place {
            id: project_id.to_owned(),
            path: scratch_folder(ctx, ""),
        });
    }
    let project = ctx.require_project(project_id).await?;
    Ok(Place {
        id: project.id,
        path: project.path,
    })
}

/// The folder `name` among those of chats without a project.
pub(super) fn scratch_folder(ctx: &AppCtx, name: &str) -> String {
    let folder = ctx.core.data_dir.join("scratch").join(name);
    folder.to_string_lossy().into_owned()
}

/// The bot, after confirming the project exists and still has it.
pub(super) async fn require_bot(
    ctx: &AppCtx,
    project_id: &str,
    bot_id: &str,
) -> Result<ProjectBot, ApiError> {
    require_place(ctx, project_id).await?;
    let (project, bot) = (project_id.to_owned(), bot_id.to_owned());
    let found = ctx
        .core
        .db
        .call(move |db| db.project_bots.get(&project, &bot))
        .await?;
    still_there(found)
}

/// The bot a chat of the project asks, which may be one without a project.
pub(super) async fn require_askable(
    ctx: &AppCtx,
    project_id: &str,
    bot_id: &str,
) -> Result<ProjectBot, ApiError> {
    require_place(ctx, project_id).await?;
    let (project, bot) = (project_id.to_owned(), bot_id.to_owned());
    let found = ctx
        .core
        .db
        .call(move |db| db.project_bots.askable(&project, &bot))
        .await?;
    still_there(found)
}

fn still_there(bot: Option<ProjectBot>) -> Result<ProjectBot, ApiError> {
    let bot = bot.ok_or_else(|| ApiError::NotFound("Bot not found".into()))?;
    if bot.removed_at.is_some() {
        return Err(ApiError::Conflict(format!(
            "{} was removed. You can still read its chats.",
            bot.name
        )));
    }
    Ok(bot)
}

async fn directory(
    State(ctx): State<Arc<AppCtx>>,
    Path(project_id): Path<String>,
) -> Result<Response, ApiError> {
    let id = require_place(&ctx, &project_id).await?.id;
    let directory = ctx
        .core
        .db
        .call(move |db| db.project_bots.directory(&id))
        .await?;
    Ok(ok(directory))
}

/// The name as it is stored.
pub(super) fn check_name(name: &str) -> Result<String, ApiError> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > MAX_NAME {
        return Err(invalid("A bot needs a name of 1 to 64 characters"));
    }
    Ok(name.to_owned())
}

fn new_bot(body: CreateBotBody) -> Result<NewProjectBot, ApiError> {
    let name = check_name(&body.name)?;
    check_text(&body.instructions, "instructions")?;
    let model = body.model.filter(|model| !model.trim().is_empty());
    Ok(NewProjectBot {
        name,
        instructions: body.instructions,
        adapter_id: body.adapter_id,
        model,
        skills: super::project_bot_skills::normalize(body.skills)?,
        delegation: body.delegation,
        face: body.face,
    })
}

pub(super) fn name_taken(name: &str, holder: NameHolder) -> ApiError {
    ApiError::Conflict(match holder {
        NameHolder::Project(project) => {
            format!("{project} already has a bot named {name}. Choose another name.")
        }
        NameHolder::NoProject => {
            format!("You already have a bot named {name} without a project. Choose another name.")
        }
        NameHolder::Coordinator => {
            format!("Every project already has a {name}. Choose another name.")
        }
    })
}

async fn create(
    State(ctx): State<Arc<AppCtx>>,
    Path(project_id): Path<String>,
    body: RequestJson<CreateBotBody>,
) -> Result<Response, ApiError> {
    let bot = new_bot(body.0?)?;
    let project = require_place(&ctx, &project_id).await?;
    require_adapter(&ctx, &bot.adapter_id)?;
    super::project_bot_skills::require_available(&ctx, project.path, &bot.adapter_id, &bot.skills)
        .await?;
    let id = project.id;
    let name = bot.name.clone();
    let created = ctx
        .core
        .db
        .call(move |db| db.project_bots.create(&id, &bot))
        .await?;
    match created {
        BotCreate::Created(bot) => Ok(ok(*bot)),
        BotCreate::NameTaken(holder) => Err(name_taken(&name, holder)),
    }
}

async fn save_instructions(
    State(ctx): State<Arc<AppCtx>>,
    Path(project_id): Path<String>,
    body: RequestJson<InstructionsBody>,
) -> Result<Response, ApiError> {
    let body = body.0?;
    check_text(&body.project_instructions, "projectInstructions")?;
    check_text(&body.my_instructions, "myInstructions")?;
    let id = ctx.require_project(&project_id).await?.id;
    let saved = ctx
        .core
        .db
        .call(move |db| {
            db.project_bots.save_instructions(
                &id,
                body.revision,
                &body.project_instructions,
                &body.my_instructions,
            )
        })
        .await?;
    match saved {
        InstructionsSave::Saved(directory) => Ok(ok(directory)),
        InstructionsSave::Stale => Err(ApiError::Conflict(
            "These instructions changed since you opened them".into(),
        )),
    }
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route(
            "/api/projects/{project_id}/bots",
            get(directory).post(create),
        )
        .route(
            "/api/projects/{project_id}/bots/instructions",
            put(save_instructions),
        )
        .merge(super::project_bot_edits::router())
        .merge(super::project_bot_chats::router())
        .merge(super::project_bot_skills::router())
}

#[cfg(test)]
#[path = "project_bots_tests.rs"]
mod tests;
