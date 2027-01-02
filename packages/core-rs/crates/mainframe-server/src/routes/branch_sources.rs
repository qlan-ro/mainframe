use crate::{
    ctx::AppCtx,
    respond::{ApiError, ok},
    routes::body::RequestJson,
};
use axum::{
    Extension, Router,
    extract::{Path, State},
    response::Response,
    routing::get,
};
use mainframe_db::{
    branch_sources::{self, Source},
    session_moves,
};
use serde::Deserialize;
use std::sync::Arc;

mod cloud;
mod end;
mod frame;
mod health;
mod history;
mod relay;
mod rows;
mod sender;
mod status;
mod title;
mod viewer;

pub(crate) use cloud::Cloud;
pub(crate) use end::end_shares;
pub(crate) use relay::{device as relay_device, refusal as relay_refusal};
pub(crate) use rows::{Projection, Row, project_rows, turn_state, visible};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Start {
    ticket: String,
    source_id: String,
    revision: String,
}

async fn blocked(ctx: &AppCtx, id: &str) -> Result<bool, ApiError> {
    let id = id.to_owned();
    let blocked = ctx
        .core
        .db
        .call(move |db| {
            Ok(session_moves::get(db.connection(), &id)?.is_some()
                || crate::routes::session_moves::eligible::bot_kind(db, &id)?.is_some())
        })
        .await?;
    Ok(blocked)
}

async fn validate(ctx: &AppCtx, id: &str) -> Result<(), ApiError> {
    if blocked(ctx, id).await? {
        return Err(ApiError::Conflict(
            "Choose an active project session. To share a topic from Home, fork it first.".into(),
        ));
    }
    Ok(())
}

fn configured(cloud: Option<Cloud>) -> Result<Cloud, ApiError> {
    cloud.ok_or_else(|| {
        ApiError::Unavailable(
            "This worker needs a Mainframe Cloud connection to share a session.".into(),
        )
    })
}

async fn stop(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, source_id)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    let stopped = ctx
        .core
        .db
        .call(move |db| {
            let conn = db.connection();
            let Some(source) = branch_sources::list(conn)?
                .into_iter()
                .find(|s| s.source_id == source_id)
            else {
                return Ok(false);
            };
            if db
                .chats
                .get(&source.chat_id)?
                .is_none_or(|chat| chat.project_id != project)
            {
                return Ok(false);
            }
            branch_sources::end(conn, &source_id, &source.ticket, None)?;
            Ok(true)
        })
        .await?;
    Ok(ok(stopped))
}

async fn own(
    State(ctx): State<Arc<AppCtx>>,
    Extension(cloud): Extension<Option<Cloud>>,
    Path((project, source_id)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    let cloud = configured(cloud)?;
    let source = ctx
        .core
        .db
        .call(move |db| {
            Ok(branch_sources::list(db.connection())?
                .into_iter()
                .find(|s| s.source_id == source_id))
        })
        .await?
        .ok_or_else(|| ApiError::NotFound("This share is unavailable.".into()))?;
    cloud
        .pending(&source, &ctx.core.data_dir)
        .await
        .map_err(|_| ApiError::Unavailable("Couldn’t verify this share.".into()))?;
    let frame = frame::snapshot(&ctx, &source.chat_id, Some(&project)).await?;
    if !frame.reviewed(&source) {
        return Err(ApiError::Conflict("Shared history has changed.".into()));
    }
    Ok(ok(frame))
}

async fn preview(
    State(ctx): State<Arc<AppCtx>>,
    Extension(cloud): Extension<Option<Cloud>>,
    Path((project, id)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    configured(cloud)?;
    validate(&ctx, &id).await?;
    Ok(ok(frame::snapshot(&ctx, &id, Some(&project)).await?))
}

async fn publish(
    State(ctx): State<Arc<AppCtx>>,
    Extension(cloud): Extension<Option<Cloud>>,
    Path((project, id)): Path<(String, String)>,
    input: RequestJson<Start>,
) -> Result<Response, ApiError> {
    let cloud = configured(cloud)?;
    let start = input.0?;
    if start.ticket.len() != 43
        || start.source_id.len() > 71
        || !start.source_id.starts_with("branch_")
    {
        return Err(ApiError::BadRequest("Check the sharing request.".into()));
    }
    validate(&ctx, &id).await?;
    let frame = frame::snapshot(&ctx, &id, Some(&project)).await?;
    if frame.revision != start.revision {
        return Err(ApiError::Conflict(
            "The session changed. Review it again.".into(),
        ));
    }
    let source = Source {
        source_id: start.source_id,
        ticket: start.ticket,
        endpoint: cloud.endpoint.clone(),
        count: frame.count(),
        prefix: frame.anchor(frame.count())?,
        chat_id: id,
        // The worker sends it once the share is live.
        title: String::new(),
    };
    cloud
        .pending(&source, &ctx.core.data_dir)
        .await
        .map_err(|_| {
            ApiError::Unavailable("Couldn’t verify this share with Mainframe Cloud.".into())
        })?;
    ctx.core
        .db
        .call(move |db| branch_sources::register(db.connection(), &source))
        .await?;
    Ok(ok(()))
}

pub(crate) fn router(ctx: &Arc<AppCtx>) -> Router<Arc<AppCtx>> {
    let cloud = Cloud::configured();
    if let Some(client) = cloud.clone() {
        sender::start(Arc::downgrade(ctx), client);
    }
    mounted(ctx, cloud)
}

fn mounted(ctx: &Arc<AppCtx>, cloud: Option<Cloud>) -> Router<Arc<AppCtx>> {
    Router::new()
        .route(
            "/api/projects/{project}/shared-views/{source}",
            get(own).delete(stop),
        )
        .route(
            "/api/projects/{project}/branch-sources/{chat}",
            get(preview).post(publish),
        )
        .route(
            "/api/projects/{project}/branch-sources/{chat}/status",
            get(status::status),
        )
        .route(
            "/api/projects/{project}/branch-sources/{chat}/title",
            get(title::title),
        )
        .merge(relay::routes(ctx))
        .layer(Extension(cloud))
        .layer(axum::middleware::from_fn(crate::middleware::private))
}
