//! `GET /api/quit-work`: what stops when the desktop app quits and takes this process with it, by name.

use std::collections::{BTreeMap, HashSet};
use std::sync::Arc;

use axum::Router;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Json, Response};
use axum::routing::get;
use mainframe_chat::chat_manager::{ChatManager, is_side_chat};
use mainframe_types::chat::Chat;
use serde::Serialize;

use crate::ctx::AppCtx;
use crate::routes::restart::working_ids;

/// An automation due by the next morning would be missed by a quit in the evening.
const SOON_MS: i64 = 12 * 60 * 60 * 1000;

#[derive(Serialize)]
struct QuitWork {
    pid: u32,
    sessions: Vec<Working>,
    automation: Option<Due>,
}

#[derive(Debug, PartialEq, Serialize)]
struct Working {
    title: String,
    project: Option<String>,
}

#[derive(Serialize)]
struct Due {
    name: String,
    at: i64,
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new().route("/api/quit-work", get(quit_work))
}

async fn quit_work(State(ctx): State<Arc<AppCtx>>) -> Response {
    match collect(&ctx).await {
        Some(work) => Json(work).into_response(),
        None => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}

async fn collect(ctx: &AppCtx) -> Option<QuitWork> {
    let ids = working_ids(ctx).await?;
    let engine = ctx.services.automations.as_ref()?;
    let automations = engine.list().await.ok()?;
    let mut sessions = working_sessions(ctx, ids.clone()).await?;
    for id in &ids {
        let Some(run) = engine.get_run(id).await.ok().flatten() else {
            continue;
        };
        let of_run = automations.iter().find(|a| a.id == run.automation_id);
        sessions.extend(of_run.map(|automation| Working {
            title: automation.name.clone(),
            project: None,
        }));
    }
    let soon = chrono::Utc::now().timestamp_millis() + SOON_MS;
    let due = automations
        .into_iter()
        .filter_map(|a| Some((a.next_run_at?, a.name)))
        .filter(|(at, _)| *at <= soon)
        .min();
    Some(QuitWork {
        pid: std::process::id(),
        sessions,
        automation: due.map(|(at, name)| Due { name, at }),
    })
}

async fn working_sessions(ctx: &AppCtx, ids: HashSet<String>) -> Option<Vec<Working>> {
    let manager = ctx.chat.chat_manager.clone();
    let read = move || {
        let chats = ids.iter().filter_map(|id| listed(&manager, id));
        chats
            .map(|chat| (chat.id.clone(), chat))
            .collect::<BTreeMap<_, _>>()
    };
    let chats = tokio::task::spawn_blocking(read).await.ok()?;
    let projects = ctx.core.db.call(|db| db.projects.list()).await.ok()?;
    let mut rows: Vec<_> = chats
        .into_values()
        .map(|chat| Working {
            project: projects
                .iter()
                .find(|project| project.id == chat.project_id)
                .map(|project| project.name.clone()),
            title: chat
                .title
                .filter(|title| !title.trim().is_empty())
                .unwrap_or_else(|| "Untitled session".into()),
        })
        .collect();
    rows.sort_by(|a, b| (&a.project, &a.title).cmp(&(&b.project, &b.title)));
    Some(rows)
}

/// The session the person sees for a chat: a task and a side chat belong to the one that opened them.
fn listed(manager: &ChatManager, id: &str) -> Option<Chat> {
    let mut chat = manager.get_chat(id)?;
    while chat.is_delegated() || is_side_chat(&chat) {
        let parent = chat.parent_chat_id.clone().flatten();
        let Some(parent) = parent.and_then(|id| manager.get_chat(&id)) else {
            break;
        };
        chat = parent;
    }
    Some(chat)
}

#[cfg(test)]
#[path = "quit_tests.rs"]
mod tests;
