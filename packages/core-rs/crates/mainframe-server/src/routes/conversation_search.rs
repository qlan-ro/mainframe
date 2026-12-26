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
use mainframe_acp::history_search::ConversationIndex;
use serde::Deserialize;
use serde_json::json;
use tokio::sync::Mutex;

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
    index: ConversationIndex,
}

#[derive(Default)]
struct Index {
    entries: VecDeque<Entry>,
    bytes: usize,
}

impl Index {
    fn insert(&mut self, entry: Entry) {
        const LIMIT: usize = 32 * 1024 * 1024;
        if entry.index.bytes() > LIMIT || entry.index.bytes() == 0 {
            return;
        }
        self.bytes += entry.index.bytes();
        self.entries.push_back(entry);
        while self.bytes > LIMIT || self.entries.len() > 2048 {
            if let Some(old) = self.entries.pop_front() {
                self.bytes -= old.index.bytes();
            }
        }
    }

    async fn lookup(
        &mut self,
        ctx: &AppCtx,
        id: String,
        revision: String,
        query: &str,
    ) -> Result<Option<String>, ()> {
        if let Some(entry) = self
            .entries
            .iter()
            .rev()
            .find(|e| e.id == id && e.revision == revision)
        {
            return Ok(entry.index.latest(query));
        }
        let rows = ctx
            .chat
            .chat_manager
            .search_history_rows(&id)
            .await
            .map_err(|_| ())?;
        let index = tokio::task::spawn_blocking(move || ConversationIndex::build(&rows))
            .await
            .map_err(|_| ())?;
        let snippet = index.latest(query);
        self.insert(Entry {
            id,
            revision,
            index,
        });
        Ok(snippet)
    }
}

async fn search(
    State(ctx): State<Arc<AppCtx>>,
    Extension(index): Extension<Arc<Mutex<Index>>>,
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
        .layer(Extension(Arc::new(Mutex::new(Index::default()))))
}

async fn match_sessions(
    ctx: &AppCtx,
    index: &Mutex<Index>,
    ids: Vec<String>,
    revisions: &mut HashMap<String, String>,
    query: &str,
) -> (Vec<serde_json::Value>, usize) {
    let mut hits = Vec::new();
    let mut skipped = 0;
    for id in ids {
        let Some(revision) = revisions.remove(&id) else {
            continue;
        };
        match index
            .lock()
            .await
            .lookup(ctx, id.clone(), revision, query)
            .await
        {
            Ok(Some(snippet)) => hits.push(json!({"id": id, "snippet": snippet})),
            Ok(None) => (),
            Err(()) => skipped += 1,
        }
    }
    (hits, skipped)
}
