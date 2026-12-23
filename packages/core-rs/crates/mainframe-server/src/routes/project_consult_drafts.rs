use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::Response;
use mainframe_db::artifact_drafts;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::sync::Arc;

use super::{ConsultBody, Home, require_origin};
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};

#[derive(Deserialize, Serialize, Clone)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct DraftRef {
    project_id: String,
    origin: String,
    id: String,
    revision: i64,
}

pub(super) async fn drafts(
    State(ctx): State<Arc<AppCtx>>,
    Path(project): Path<String>,
    Query(home): Query<Home>,
) -> Result<Response, ApiError> {
    require_origin(&ctx, &project, &home.home_chat_id).await?;
    let (origin, rows) = ctx
        .core
        .db
        .call(move |db| {
            Ok((
                db.project_bots.consult_origin()?,
                artifact_drafts::list(db, &project)?,
            ))
        })
        .await?;
    Ok(ok(rows
        .into_iter()
        .filter(|draft| draft.base.is_none())
        .map(|d| {
            json!({
                "origin": origin, "id": d.id, "projectId": d.project_id, "revision": d.revision,
                "title": d.title, "cloud": d.base.is_some()
            })
        })
        .collect::<Vec<_>>()))
}

fn draft_text(draft: artifact_drafts::Draft, revision: i64) -> Result<String, ApiError> {
    if draft.summary.revision != revision {
        return Err(ApiError::Conflict(
            "This draft changed. Select it again.".into(),
        ));
    }
    if draft.summary.base.is_some() {
        return Err(ApiError::BadRequest(
            "Cloud drafts cannot be sent to a private bot.".into(),
        ));
    }
    if draft
        .files
        .iter()
        .map(|file| file.content.len())
        .sum::<usize>()
        > 128 * 1024
    {
        return Err(ApiError::new(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Choose a draft up to 128 KiB total.",
        ));
    }
    let invalid = || ApiError::BadRequest("Choose a draft with only UTF-8 text files.".into());
    if draft.files.is_empty() {
        return Err(invalid());
    }
    let mut text = format!(
        "Attached draft, artifactId {}, revision {revision}",
        draft.summary.id
    );
    for (index, file) in draft.files.iter().enumerate() {
        let content = std::str::from_utf8(&file.content).map_err(|_| invalid())?;
        if content
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\t' | '\r' | '\n'))
        {
            return Err(invalid());
        }
        text.push_str(&format!("\n\nFile {}\n", index + 1));
        text.push_str(content);
    }
    Ok(text)
}

pub(super) async fn prompt(
    ctx: &AppCtx,
    project: &str,
    body: &ConsultBody,
) -> Result<String, ApiError> {
    let Some(reference) = body.draft.clone() else {
        return Ok(body.question.clone());
    };
    if reference.project_id != project {
        return Err(ApiError::BadRequest(
            "Select a draft from this project.".into(),
        ));
    }
    let draft = ctx
        .core
        .db
        .call(move |db| {
            if reference.origin != db.project_bots.consult_origin()? {
                return Err(mainframe_db::DbError::Invalid(
                    "Select a draft on this worker.".into(),
                ));
            }
            artifact_drafts::get(db, &reference.project_id, &reference.id)
        })
        .await
        .map_err(|error| match error {
            mainframe_db::DbError::NotFound { .. } => {
                ApiError::Conflict("Draft unavailable. Select it again.".into())
            }
            _ => error.into(),
        })?;
    let context = draft_text(draft, reference.revision)?;
    Ok(format!("{}\n\n{context}", body.question))
}
