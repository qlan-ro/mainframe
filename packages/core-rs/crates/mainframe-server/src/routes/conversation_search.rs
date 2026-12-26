use std::collections::HashSet;
use std::sync::Arc;
use std::time::Instant;

use axum::{
    Extension, Router,
    body::Bytes,
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::post,
};
use futures_util::{StreamExt, stream};
use mainframe_acp::history_search::ConversationIndex;
use mainframe_adapter_api::transcript_lookup;
use serde::Deserialize;
use serde_json::json;
use tokio::sync::Semaphore;

use crate::{
    ctx::AppCtx,
    respond::{ApiError, fail, ok},
    routes::body::parse_body,
};

#[derive(Deserialize)]
struct Search {
    ids: Vec<String>,
    query: String,
}

const READERS: usize = 4;
struct Searches {
    slots: Semaphore,
}
impl Searches {
    async fn lookup(
        &self,
        ctx: &AppCtx,
        id: &str,
        query: &str,
    ) -> Result<Option<(&'static str, String)>, ()> {
        let _slot = self.slots.acquire().await.map_err(|_| ())?;
        let index = ctx
            .chat
            .chat_manager
            .index_conversation(id, ConversationIndex::build)
            .await
            .map_err(|_| ())?;
        let term = query.to_owned();
        tokio::task::spawn_blocking(move || index.latest(&term))
            .await
            .map_err(|_| ())
    }
}

async fn search(
    State(ctx): State<Arc<AppCtx>>,
    Extension(index): Extension<Arc<Searches>>,
    body: Bytes,
) -> Response {
    let start = Instant::now();
    let Some(Search { ids, query }) = parse_body(&body) else {
        return fail(
            StatusCode::BAD_REQUEST,
            "Expected session IDs and a search term",
        );
    };
    if ids.len() > 24 || query.trim().is_empty() || query.len() > 512 {
        return fail(StatusCode::BAD_REQUEST, "Invalid search size");
    }
    let wanted = ids.clone();
    let chats = match ctx
        .core
        .db
        .call(move |db| db.chats.named(&wanted, true))
        .await
    {
        Ok(rows) => rows,
        Err(error) => return ApiError::internal("search sessions", error).into_response(),
    };
    let mut allowed: HashSet<_> = chats
        .into_iter()
        .filter(|c| c.automation_run_id.is_none())
        .map(|c| c.id)
        .collect();
    let matching = match_sessions(&ctx, &index, ids, &mut allowed, &query);
    let (hits, skipped) = transcript_lookup::share_folders(matching).await;
    let elapsed = start.elapsed().as_millis();
    tracing::debug!(search_ms = %elapsed, matches = hits.len(), skipped, "conversation search");
    ok(json!({"hits": hits, "skipped": skipped, "elapsedMs": elapsed}))
}

pub(super) fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/chats/search/text", post(search))
        .layer(Extension(Arc::new(Searches {
            slots: Semaphore::new(READERS),
        })))
}

async fn match_sessions(
    ctx: &AppCtx,
    index: &Searches,
    ids: Vec<String>,
    allowed: &mut HashSet<String>,
    query: &str,
) -> (Vec<serde_json::Value>, usize) {
    let mut hits = Vec::new();
    let mut skipped = 0;
    let sessions = ids.into_iter().filter(|id| allowed.remove(id));
    let mut results = stream::iter(sessions)
        .map(|id| async move {
            let result = index.lookup(ctx, &id, query).await;
            (id, result)
        })
        .buffered(READERS);
    while let Some((id, result)) = results.next().await {
        match result {
            Ok(Some((role, snippet))) => {
                hits.push(json!({"id": id, "role": role, "snippet": snippet}))
            }
            Ok(None) => (),
            Err(()) => skipped += 1,
        }
    }
    (hits, skipped)
}
