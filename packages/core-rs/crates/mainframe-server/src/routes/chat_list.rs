use crate::{
    ctx::AppCtx,
    respond::{ApiError, fail, ok},
};
use axum::extract::Path;
use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use mainframe_types::chat::Chat;
use serde::Deserialize;
use std::sync::Arc;

const TAG_ALLOWED: fn(char) -> bool = |c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-';

fn tag_ok(tag: &str) -> bool {
    !tag.is_empty() && tag.chars().all(TAG_ALLOWED)
}

fn split_csv(value: &str) -> Vec<String> {
    value
        .split(',')
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .collect()
}

#[derive(Deserialize)]
pub(crate) struct ListQuery {
    recent: Option<u32>,
    descendants: Option<String>,
    keep: Option<String>,
    ids: Option<String>,
    pub(crate) project: Option<String>,
    pub(crate) tags: Option<String>,
    pub(crate) synthetic: Option<String>,
    #[serde(rename = "includeTemporary")]
    pub(crate) include_temporary: Option<bool>,
}

pub(crate) async fn list(State(ctx): State<Arc<AppCtx>>, Query(q): Query<ListQuery>) -> Response {
    if let Some(root) = q.descendants {
        return match ctx
            .core
            .db
            .call(move |db| db.chats.descendants(&root))
            .await
        {
            Ok(rows) => ok(ctx.chat.chat_manager.enrich_all(rows)),
            Err(error) => ApiError::internal("list descendants", error).into_response(),
        };
    }
    if let Some(ids) = q.ids {
        let temporary = q.include_temporary.unwrap_or(false);
        return list_named(&ctx, split_csv(&ids), temporary).await;
    }
    if let Some(limit) = q.recent {
        return list_recent(&ctx, q, limit).await;
    }
    // Every parsed tag must match [a-z0-9-]+ or the whole query 400s.
    let tags_all: Option<Vec<String>> = match &q.tags {
        Some(raw) => {
            let parts = split_csv(raw);
            if !parts.iter().all(|t| tag_ok(t)) {
                return fail(StatusCode::BAD_REQUEST, "Tag values must match [a-z0-9-]+");
            }
            Some(parts)
        }
        None => None,
    };
    let synth: Vec<String> = q.synthetic.as_deref().map(split_csv).unwrap_or_default();
    let has_worktree = synth.iter().any(|s| s == "has-worktree");
    let include_temporary = q.include_temporary.unwrap_or(false);
    crate::respond::storage(ctx.chat.chat_manager.list_filtered(
        q.project.as_deref(),
        tags_all.as_deref(),
        has_worktree,
        true,
        include_temporary,
    ))
}

async fn list_named(ctx: &AppCtx, ids: Vec<String>, temporary: bool) -> Response {
    match ctx
        .core
        .db
        .call(move |db| db.chats.named(&ids, temporary))
        .await
    {
        Ok(rows) => ok(ctx.chat.chat_manager.enrich_all(rows)),
        Err(error) => ApiError::internal("list named sessions", error).into_response(),
    }
}

async fn list_recent(ctx: &AppCtx, q: ListQuery, limit: u32) -> Response {
    if q.project.is_some() || q.tags.is_some() || q.synthetic.is_some() || limit == 0 {
        return fail(
            StatusCode::BAD_REQUEST,
            "Recent sessions require a positive limit and no filters",
        );
    }
    let keep = q.keep.as_deref().map(split_csv).unwrap_or_default();
    let temporary = q.include_temporary.unwrap_or(false);
    match ctx
        .core
        .db
        .call(move |db| db.chats.recent(limit, temporary, &keep))
        .await
    {
        Ok(rows) => ok(ctx.chat.chat_manager.enrich_all(rows)),
        Err(error) => ApiError::internal("list recent sessions", error).into_response(),
    }
}

#[derive(Deserialize)]
pub(crate) struct ListForProjectQuery {
    #[serde(rename = "includeTemporary")]
    pub(crate) include_temporary: Option<bool>,
}

/// `ChatsRepository::list` (backing both the facade and db paths here) is the
/// SAME unfiltered read `remove_project` uses internally, so it must keep
/// returning temporary chats; this route filters the result itself instead of
/// adding a filter to that shared read. Also drops a side chat (temporary with
/// a parent) even with `include_temporary` set — `list`'s DB-layer filter
/// already excludes it.
fn filter_temporary(chats: Vec<Chat>, include_temporary: bool) -> Vec<Chat> {
    let is_side_chat =
        |c: &Chat| c.temporary && c.parent_chat_id.as_ref().is_some_and(|p| p.is_some());
    chats
        .into_iter()
        .filter(|c| !is_side_chat(c) && (include_temporary || !c.temporary))
        .collect()
}

pub(crate) async fn list_for_project(
    State(ctx): State<Arc<AppCtx>>,
    Path(project_id): Path<String>,
    Query(q): Query<ListForProjectQuery>,
) -> Response {
    let include_temporary = q.include_temporary.unwrap_or(false);
    crate::respond::storage(
        ctx.chat
            .chat_manager
            .list_chats(&project_id)
            .map(|chats| filter_temporary(chats, include_temporary)),
    )
}
