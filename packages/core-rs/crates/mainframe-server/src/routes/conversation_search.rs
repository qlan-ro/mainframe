use std::collections::{HashMap, VecDeque};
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
use serde::Deserialize;
use serde_json::json;
use tokio::sync::{Mutex, Semaphore};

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

struct Entry {
    id: String,
    revision: String,
    index: Arc<ConversationIndex>,
}

#[derive(Default)]
struct Index {
    entries: HashMap<String, Entry>,
    order: VecDeque<String>,
    bytes: usize,
}

impl Index {
    fn insert(&mut self, entry: Entry) {
        const LIMIT: usize = 32 * 1024 * 1024;
        if entry.index.bytes() > LIMIT || entry.index.bytes() == 0 {
            return;
        }
        if let Some(old) = self.entries.remove(&entry.id) {
            self.bytes -= old.index.bytes();
            self.order.retain(|id| id != &entry.id);
        }
        self.bytes += entry.index.bytes();
        self.order.push_back(entry.id.clone());
        self.entries.insert(entry.id.clone(), entry);
        while self.bytes > LIMIT || self.entries.len() > 16384 {
            if let Some(old) = self
                .order
                .pop_front()
                .and_then(|id| self.entries.remove(&id))
            {
                self.bytes -= old.index.bytes();
            }
        }
    }
}

const READERS: usize = 4;
struct Searches {
    cache: Mutex<Index>,
    slots: Semaphore,
}
impl Searches {
    async fn lookup(
        &self,
        ctx: &AppCtx,
        id: &str,
        revision: String,
        query: &str,
    ) -> Result<Option<String>, ()> {
        let _slot = self.slots.acquire().await.map_err(|_| ())?;
        let cached = self
            .cache
            .lock()
            .await
            .entries
            .get(id)
            .filter(|e| e.revision == revision)
            .map(|e| e.index.clone());
        let index = match cached {
            Some(index) => index,
            None => {
                let index = Arc::new(
                    ctx.chat
                        .chat_manager
                        .index_conversation(id, ConversationIndex::build)
                        .await
                        .map_err(|_| ())?,
                );
                self.cache.lock().await.insert(Entry {
                    id: id.to_owned(),
                    revision,
                    index: index.clone(),
                });
                index
            }
        };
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
    let mut revisions: HashMap<_, _> = chats
        .into_iter()
        .filter(|c| c.automation_run_id.is_none())
        .map(|c| (c.id, c.updated_at))
        .collect();
    let (hits, skipped) = match_sessions(&ctx, &index, ids, &mut revisions, &query).await;
    let elapsed = start.elapsed().as_millis();
    tracing::debug!(search_ms = %elapsed, matches = hits.len(), skipped, "conversation search");
    ok(json!({"hits": hits, "skipped": skipped, "elapsedMs": elapsed}))
}

pub(super) fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/chats/search/text", post(search))
        .layer(Extension(Arc::new(Searches {
            cache: Mutex::default(),
            slots: Semaphore::new(READERS),
        })))
}

async fn match_sessions(
    ctx: &AppCtx,
    index: &Searches,
    ids: Vec<String>,
    revisions: &mut HashMap<String, String>,
    query: &str,
) -> (Vec<serde_json::Value>, usize) {
    let mut hits = Vec::new();
    let mut skipped = 0;
    let sessions = ids
        .into_iter()
        .filter_map(|id| revisions.remove(&id).map(|revision| (id, revision)));
    let mut results = stream::iter(sessions)
        .map(|(id, revision)| async move {
            let result = index.lookup(ctx, &id, revision, query).await;
            (id, result)
        })
        .buffered(READERS);
    while let Some((id, result)) = results.next().await {
        match result {
            Ok(Some(snippet)) => hits.push(json!({"id": id, "snippet": snippet})),
            Ok(None) => (),
            Err(()) => skipped += 1,
        }
    }
    (hits, skipped)
}
