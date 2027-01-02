//! `GET /shared-bot/sessions[/{id}]`: every member with access reads every
//! conversation of the bot, as text rows. Tool rows name the tool only.

use std::sync::Arc;

use axum::Extension;
use axum::extract::{Path, Query, State};
use axum::response::Response;
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use mainframe_db::shared_bots::{self, SharedSession};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};

use super::access::Access;
use super::control::{self, Ask};
use super::rows::{Row, rows};
use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};

/// One conversation in the list, with what its run is doing.
#[derive(Serialize)]
struct Listed {
    #[serde(flatten)]
    session: SharedSession,
    running: bool,
    #[serde(flatten)]
    waiting: control::Waiting,
}

#[derive(Serialize)]
struct Detail {
    #[serde(flatten)]
    session: SharedSession,
    running: bool,
    #[serde(flatten)]
    waiting: control::Waiting,
    #[serde(skip_serializing_if = "Option::is_none")]
    permission: Option<Ask>,
    #[serde(rename = "canStop")]
    can_stop: bool,
    rows: Vec<Row>,
}

#[derive(Deserialize)]
pub(super) struct Known {
    revision: Option<String>,
}

impl Detail {
    /// Covers everything this reader is shown, their own permission request included.
    fn revision(&self) -> Result<String, ApiError> {
        let shown = serde_json::to_vec(self)
            .map_err(|error| ApiError::internal("shared conversation revision", error))?;
        Ok(URL_SAFE_NO_PAD.encode(&Sha256::digest(shown)[..18]))
    }
}

pub(super) fn is_running(ctx: &AppCtx, chat_id: &str) -> bool {
    let manager = &ctx.chat.chat_manager;
    manager.is_chat_working(chat_id) || !manager.get_queued_for_chat(chat_id).is_empty()
}

pub(super) async fn list(
    State(ctx): State<Arc<AppCtx>>,
    Extension(access): Extension<Arc<Access>>,
) -> Result<Response, ApiError> {
    let bot = access.bot.id.clone();
    let sessions = ctx
        .core
        .db
        .call(move |db| shared_bots::sessions(db.connection(), &bot))
        .await?;
    let listed: Vec<Listed> = sessions
        .into_iter()
        .map(|(session, chat_id)| Listed {
            waiting: control::pending(
                &ctx,
                &chat_id,
                session.membership_id == access.membership_id,
            )
            .0,
            session,
            running: is_running(&ctx, &chat_id),
        })
        .collect();
    Ok(ok(listed))
}

pub(super) async fn read(
    State(ctx): State<Arc<AppCtx>>,
    Extension(access): Extension<Arc<Access>>,
    Path(id): Path<String>,
    Query(known): Query<Known>,
) -> Result<Response, ApiError> {
    let bot = access.bot.id.clone();
    let (session, chat_id) = ctx
        .core
        .db
        .call(move |db| shared_bots::session(db.connection(), &bot, &id))
        .await?
        .ok_or_else(|| ApiError::NotFound("Chat not found".into()))?;
    let manager = &ctx.chat.chat_manager;
    let running = is_running(&ctx, &chat_id);
    let messages = manager
        .try_get_live_messages(&chat_id)
        .await
        .unwrap_or_default();
    let ends = ctx.chat.facade_hub.page_row_stamp(&chat_id).ends;
    let initiator = session.membership_id == access.membership_id;
    let (waiting, permission) = control::pending(&ctx, &chat_id, initiator);
    let detail = Detail {
        can_stop: control::may_stop(&access, &session),
        session,
        running,
        waiting,
        permission,
        rows: rows(&messages, running, &ends),
    };
    let revision = detail.revision()?;
    if known.revision.as_ref() == Some(&revision) {
        return Ok(ok(json!({ "unchanged": true, "revision": revision })));
    }
    Ok(ok(Revised { revision, detail }))
}

#[derive(Serialize)]
struct Revised {
    revision: String,
    #[serde(flatten)]
    detail: Detail,
}
