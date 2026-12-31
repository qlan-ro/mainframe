//! What automations did while the person was away.

use std::sync::Arc;

use axum::extract::{Path, State};
use axum::response::Response;
use mainframe_db::assistant_automations::told_in_a_chat;
use mainframe_types::automation::AutomationNews;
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
        Ok((news, waiting)) => {
            let news = untold(&ctx, news).await;
            ok(json!({ "news": news, "waiting": waiting }))
        }
        Err(err) => engine_error(err),
    }
}

/// Leaves out the runs an assistant told of in its chat.
async fn untold(ctx: &AppCtx, mut news: Vec<AutomationNews>) -> Vec<AutomationNews> {
    let runs: Vec<_> = news.iter().filter_map(|row| row.run_id.clone()).collect();
    let told = ctx
        .core
        .db
        .call(move |db| told_in_a_chat(db.connection(), &runs));
    match told.await {
        Ok(told) => news.retain(|row| row.run_id.as_ref().is_none_or(|id| !told.contains(id))),
        Err(error) => tracing::warn!(%error, "failed to read which runs were told in a chat"),
    }
    news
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
