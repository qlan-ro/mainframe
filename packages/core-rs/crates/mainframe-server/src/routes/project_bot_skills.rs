//! `/api/projects/{projectId}/bots/skills`: the skills a private specialist
//! may name, read from the chosen provider for the project's directory.
//! Only names leave here; a bot never carries a skill's path or contents.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, Query, State};
use axum::response::Response;
use axum::routing::get;
use serde::{Deserialize, Serialize};

use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};

const MAX_SKILLS: usize = 32;
const MAX_SKILL_NAME: usize = 128;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BotSkill {
    name: String,
    description: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SkillsQuery {
    adapter_id: String,
}

/// Trimmed, deduplicated skill names, or why they cannot be saved.
pub(crate) fn normalize(requested: Vec<String>) -> Result<Vec<String>, ApiError> {
    let mut names: Vec<String> = Vec::new();
    for name in requested.iter().map(|name| name.trim()) {
        if name.is_empty() || names.iter().any(|kept| kept == name) {
            continue;
        }
        if name.chars().count() > MAX_SKILL_NAME || name.chars().any(char::is_control) {
            return Err(ApiError::BadRequest(
                "A skill name is one line of up to 128 characters".into(),
            ));
        }
        names.push(name.to_owned());
    }
    if names.len() > MAX_SKILLS {
        return Err(ApiError::BadRequest(format!(
            "A bot can use at most {MAX_SKILLS} skills"
        )));
    }
    Ok(names)
}

async fn available(
    ctx: &AppCtx,
    project_path: String,
    adapter_id: &str,
) -> Result<Vec<BotSkill>, ApiError> {
    super::project_bots::require_adapter(ctx, adapter_id)?;
    let provider = ctx
        .core
        .adapter_registry
        .get(adapter_id)
        .and_then(|a| a.skills());
    let Some(provider) = provider else {
        return Ok(Vec::new());
    };
    let listed = provider.list_skills(project_path).await.map_err(|error| {
        tracing::warn!(adapter_id, %error, "bot skills: listing failed");
        ApiError::Unavailable("Couldn’t read this provider’s skills. Try again.".into())
    })?;
    let mut skills: Vec<BotSkill> = Vec::new();
    for skill in listed {
        let name = skill
            .invocation_name
            .filter(|n| !n.is_empty())
            .unwrap_or(skill.name);
        if !skills.iter().any(|kept| kept.name == name) {
            skills.push(BotSkill {
                name,
                description: skill.description,
            });
        }
    }
    Ok(skills)
}

/// Fails, naming each one, when a requested skill is not on the provider.
pub(super) async fn require_available(
    ctx: &AppCtx,
    project_path: String,
    adapter_id: &str,
    requested: &[String],
) -> Result<(), ApiError> {
    if requested.is_empty() {
        return Ok(());
    }
    let skills = available(ctx, project_path, adapter_id).await?;
    let missing: Vec<&str> = requested
        .iter()
        .filter(|name| !skills.iter().any(|skill| &skill.name == *name))
        .map(String::as_str)
        .collect();
    if missing.is_empty() {
        return Ok(());
    }
    Err(ApiError::BadRequest(format!(
        "Not available for this provider in this project: {}. Remove them and try again.",
        missing.join(", ")
    )))
}

async fn list(
    State(ctx): State<Arc<AppCtx>>,
    Path(project_id): Path<String>,
    Query(query): Query<SkillsQuery>,
) -> Result<Response, ApiError> {
    let project = super::project_bots::require_place(&ctx, &project_id).await?;
    Ok(ok(available(&ctx, project.path, &query.adapter_id).await?))
}

pub(super) fn router() -> Router<Arc<AppCtx>> {
    Router::new().route("/api/projects/{project_id}/bots/skills", get(list))
}
