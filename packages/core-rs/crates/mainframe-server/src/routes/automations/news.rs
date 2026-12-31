//! What automations did while the person was away.

use std::collections::HashSet;
use std::sync::Arc;

use axum::extract::{Path, State};
use axum::response::Response;
use mainframe_db::assistant_automations::reporting;
use mainframe_types::automation::AutomationNewsKind as Kind;
use serde_json::json;

use super::{engine, engine_error, unavailable};
use crate::ctx::AppCtx;
use crate::respond::{ok, ok_empty};

/// What ran, or should have, since yesterday, and which agents may be asking something.
pub(super) async fn list(State(ctx): State<Arc<AppCtx>>) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    let found = async { Ok((engine.news().await?, engine.waiting_agents().await?)) };
    match found.await {
        Ok((mut news, waiting)) => {
            let told = told_in_a_chat(&ctx).await;
            news.retain(|row| row.kind == Kind::Missed || !told.contains(&row.automation_id));
            ok(json!({ "news": news, "waiting": waiting }))
        }
        Err(err) => engine_error(err),
    }
}

/// The automations whose assistant tells their results. A run that never started is told by nobody.
async fn told_in_a_chat(ctx: &AppCtx) -> HashSet<String> {
    let reporting = ctx.core.db.call(|db| reporting(db.connection())).await;
    reporting.unwrap_or_else(|error| {
        tracing::warn!(%error, "failed to read which automations report to a chat");
        HashSet::new()
    })
}

pub(super) async fn mark_seen(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    match engine.mark_news_seen(&id).await {
        Ok(()) => ok_empty(),
        Err(err) => engine_error(err),
    }
}
