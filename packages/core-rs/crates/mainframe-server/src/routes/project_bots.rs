//! `/api/projects/{projectId}/bots`: the project's private bot directory,
//! new specialists and the instructions their turns follow. A personal
//! specialist is created once and listed in every regular project.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::{get, put};
use serde::Deserialize;

use mainframe_db::{BotCreate, BotSettingsSave, InstructionsSave, NameHolder};
use mainframe_types::project_bots::{BotDelegation, BotSettings, NewProjectBot, ProjectBot};

use crate::ctx::AppCtx;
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
    #[serde(default)]
    personal: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct InstructionsBody {
    revision: i64,
    project_instructions: String,
    my_instructions: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct SettingsBody {
    previous: BotSettings,
    instructions: String,
    delegation: BotDelegation,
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

/// The bot, after confirming the project exists and still has it.
pub(super) async fn require_bot(
    ctx: &AppCtx,
    project_id: &str,
    bot_id: &str,
) -> Result<ProjectBot, ApiError> {
    ctx.require_project(project_id).await?;
    let (project, bot) = (project_id.to_owned(), bot_id.to_owned());
    let bot = ctx
        .core
        .db
        .call(move |db| db.project_bots.get(&project, &bot))
        .await?
        .ok_or_else(|| ApiError::NotFound("Bot not found".into()))?;
    if bot.removed_at.is_some() {
        return Err(ApiError::Conflict(format!(
            "{} was removed. You can still read its conversations.",
            bot.name
        )));
    }
    Ok(bot)
}

async fn directory(
    State(ctx): State<Arc<AppCtx>>,
    Path(project_id): Path<String>,
) -> Result<Response, ApiError> {
    let id = ctx.require_project(&project_id).await?.id;
    let directory = ctx
        .core
        .db
        .call(move |db| db.project_bots.directory(&id))
        .await?;
    Ok(ok(directory))
}

fn new_bot(body: CreateBotBody) -> Result<NewProjectBot, ApiError> {
    let name = body.name.trim();
    if name.is_empty() || name.chars().count() > MAX_NAME {
        return Err(invalid("A bot needs a name of 1 to 64 characters"));
    }
    check_text(&body.instructions, "instructions")?;
    let model = body.model.filter(|model| !model.trim().is_empty());
    Ok(NewProjectBot {
        name: name.to_owned(),
        instructions: body.instructions,
        adapter_id: body.adapter_id,
        model,
        skills: super::project_bot_skills::normalize(body.skills)?,
        delegation: body.delegation,
        personal: body.personal,
    })
}

fn name_taken(name: &str, holder: NameHolder) -> ApiError {
    ApiError::Conflict(match holder {
        NameHolder::Project(project) => {
            format!("{project} already has a bot named {name}. Choose another name.")
        }
        NameHolder::Personal => {
            format!("{name} is already one of your personal specialists. Choose another name.")
        }
        NameHolder::Coordinator => {
            format!("{name} is every project's coordinator. Choose another name.")
        }
    })
}

async fn create(
    State(ctx): State<Arc<AppCtx>>,
    Path(project_id): Path<String>,
    body: RequestJson<CreateBotBody>,
) -> Result<Response, ApiError> {
    let bot = new_bot(body.0?)?;
    if bot.personal && !ctx.core.personal_worker {
        return Err(invalid(
            "Personal specialists run only on a personal worker. Create a project bot here.",
        ));
    }
    let project = ctx.require_project(&project_id).await?;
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
        BotCreate::Created(bot) => Ok(ok(bot)),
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

async fn save_settings(
    State(ctx): State<Arc<AppCtx>>,
    Path((project_id, bot_id)): Path<(String, String)>,
    body: RequestJson<SettingsBody>,
) -> Result<Response, ApiError> {
    let body = body.0?;
    check_text(&body.instructions, "instructions")?;
    let id = ctx.require_project(&project_id).await?.id;
    let next = BotSettings {
        instructions: body.instructions,
        delegation: body.delegation,
    };
    let saved = ctx
        .core
        .db
        .call(move |db| {
            db.project_bots
                .save_bot_settings(&id, &bot_id, &body.previous, &next)
        })
        .await?;
    match saved {
        BotSettingsSave::Saved(bot) => Ok(ok(bot)),
        BotSettingsSave::Stale(bot) => Err(ApiError::Conflict(format!(
            "{}'s settings changed since you opened them. Reopen them to see the current ones.",
            bot.name
        ))),
        BotSettingsSave::Missing => Err(ApiError::NotFound("Specialist not found".into())),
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
        .route(
            "/api/projects/{project_id}/bots/{bot_id}/settings",
            put(save_settings),
        )
        .merge(super::project_bot_edits::router())
        .merge(super::project_bot_chats::router())
        .merge(super::project_bot_skills::router())
}

#[cfg(test)]
#[path = "project_bots_tests.rs"]
mod tests;
