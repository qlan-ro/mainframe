//! How one chat is shared, for the title bar. One Cloud call at most, with the share's own ticket.
use super::cloud::{Cloud, Failure};
use crate::{
    ctx::AppCtx,
    respond::{ApiError, ok},
};
use axum::{
    Extension,
    extract::{Path, State},
    response::Response,
};
use mainframe_db::branch_sources::{self, ChatShare};
use serde::{Deserialize, Serialize};
use std::sync::Arc;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Described {
    #[serde(rename = "shareId", alias = "id")]
    share_id: String,
    revision: i64,
    audience: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    membership_ids: Option<Vec<String>>,
}

#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
enum Sharing {
    Blocked,
    None,
    Live,
    Stopped,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    state: Sharing,
    #[serde(skip_serializing_if = "Option::is_none")]
    source_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    share: Option<Described>,
    /// False when Cloud could not be asked, so `share` is what it last said.
    checked: bool,
}

async fn stored(
    ctx: &AppCtx,
    project: String,
    chat: String,
) -> Result<Option<ChatShare>, ApiError> {
    let found = ctx.core.db.call(move |db| {
        let owned = db
            .chats
            .get(&chat)?
            .is_some_and(|c| c.project_id == project);
        owned
            .then(|| branch_sources::shared_chat(db.connection(), &chat))
            .transpose()
    });
    found.await?.ok_or_else(ApiError::chat_not_found)
}

async fn remember(ctx: &AppCtx, share: &ChatShare, now: &Described) -> Result<(), ApiError> {
    let text =
        serde_json::to_string(now).map_err(|error| ApiError::internal("save share", error))?;
    let source = share.source.clone();
    let db = &ctx.core.db;
    db.call(move |db| branch_sources::describe(db.connection(), &source, &text))
        .await?;
    Ok(())
}

pub(super) async fn status(
    State(ctx): State<Arc<AppCtx>>,
    Extension(cloud): Extension<Option<Cloud>>,
    Path((project, chat)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    let Some(share) = stored(&ctx, project, chat.clone()).await? else {
        return Ok(ok(Status {
            state: if super::blocked(&ctx, &chat).await? {
                Sharing::Blocked
            } else {
                Sharing::None
            },
            source_id: None,
            share: None,
            checked: true,
        }));
    };
    let known: Option<Described> = share
        .described
        .as_deref()
        .and_then(|text| serde_json::from_str(text).ok());
    let mut status = Status {
        state: if share.ended {
            Sharing::Stopped
        } else {
            Sharing::Live
        },
        source_id: Some(share.source.source_id.clone()),
        share: known,
        checked: share.ended,
    };
    if !share.ended
        && let Some(cloud) = cloud
    {
        match cloud.describe::<Described>(&share.source).await {
            Ok(now) => {
                if status.share.as_ref() != Some(&now) {
                    remember(&ctx, &share, &now).await?;
                }
                (status.share, status.checked) = (Some(now), true);
            }
            Err(Failure::Gone) => (status.state, status.checked) = (Sharing::Stopped, true),
            Err(Failure::Closed | Failure::Unavailable) => {}
        }
    }
    Ok(ok(status))
}

#[cfg(test)]
mod tests;
