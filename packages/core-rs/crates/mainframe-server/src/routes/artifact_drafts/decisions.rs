//! What a person does with an agent's change: compare it, undo it or keep it.

use std::sync::Arc;

use axum::Json;
use axum::extract::rejection::JsonRejection;
use axum::extract::{Path, State};
use axum::response::Response;
use mainframe_db::artifact_drafts::{self as drafts, Decision};
use serde_json::json;

use super::{conflict, document, encoded, input, invalid, stale};
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};

async fn decided(outcome: Decision) -> Result<Response, ApiError> {
    match outcome {
        Decision::Done(draft) => document(*draft).await,
        Decision::Stale => Ok(stale()),
        Decision::NothingToUndo => Ok(no_agent_change()),
    }
}

fn no_agent_change() -> Response {
    conflict("no_agent_change", "There is no agent change to undo.")
}

/// The files an agent's undecided change replaced, to compare the draft with.
pub(super) async fn previous(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, id)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    let found = ctx
        .core
        .db
        .call(move |db| drafts::previous_files(db, &project, &id))
        .await?;
    let Some((change, files)) = found else {
        return Ok(no_agent_change());
    };
    let files = encoded(files).await?;
    Ok(ok(
        json!({ "revision": change.previous_revision, "files": files }),
    ))
}

pub(super) async fn undo(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, id)): Path<(String, String)>,
    body: Result<Json<input::Decide>, JsonRejection>,
) -> Result<Response, ApiError> {
    let expected = body.map_err(invalid)?.0.expected_revision;
    let outcome = ctx
        .core
        .db
        .call(move |db| drafts::undo_agent_change(db, &project, &id, expected))
        .await?;
    decided(outcome).await
}

pub(super) async fn keep(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, id)): Path<(String, String)>,
    body: Result<Json<input::Decide>, JsonRejection>,
) -> Result<Response, ApiError> {
    let expected = body.map_err(invalid)?.0.expected_revision;
    let outcome = ctx
        .core
        .db
        .call(move |db| drafts::keep_agent_change(db, &project, &id, expected))
        .await?;
    decided(outcome).await
}
