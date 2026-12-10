//! Which opens the viewing warm-up (`waitFor=transcript&initialWindow=true`)
//! leaves to the paged first window, and which still get the full restore.

use std::path::Path;
use std::sync::Arc;

use mainframe_acp::ResumeOptions;
use mainframe_types::acp::jsonrpc::{JsonRpcRequest, RequestId};
use mainframe_types::chat::{ChatMessage, NewChat, ProcessState};
use mainframe_types::chat_patch::ChatPatch;
use serde_json::json;

use crate::Db;
use crate::chat_test_support::{StubAdapter, StubHistory};
use crate::ctx::AppCtx;
use crate::routes::route_test_support::{RouteClient, new_chat};

const FULL: &str = "waitFor=transcript";
const WINDOW: &str = "waitFor=transcript&initialWindow=true";

/// 60 messages in three pages, newest first.
fn history() -> StubHistory {
    let message = |n: usize| -> ChatMessage {
        serde_json::from_value(json!({"id":format!("m{n}"),"chatId":"c","type":"user",
            "timestamp":"2026-11-28T00:00:00Z","content":[{"type":"text","text":format!("message {n}")}]}))
        .unwrap()
    };
    let page = |page: usize| ((2 - page) * 20..(3 - page) * 20).map(message).collect();
    StubHistory::new((0..3).map(page).collect())
}

/// A started daemon on `db`, so nothing has cached its chats.
async fn daemon(db: &Db, data: &Path, history: Arc<StubHistory>) -> RouteClient {
    let ctx = AppCtx::test_builder(db.clone(), data.into()).build();
    let ctx = Arc::new(ctx.unwrap());
    let registry = &ctx.core.adapter_registry;
    registry.register(StubAdapter::with_history("codex", history));
    RouteClient::start(ctx).await
}

async fn chat_on(directory: &Path, process_state: Option<ProcessState>) -> (Db, String) {
    let open = || mainframe_db::DatabaseManager::open(Path::new(":memory:"));
    let db = Db::spawn(open).unwrap();
    let path = directory.to_string_lossy().into_owned();
    let id = db.call(move |db| {
        let chat = db.chats.create(&NewChat {
            adapter_id: "codex".into(),
            ..new_chat(&db.projects.create(&path, None)?.id)
        })?;
        let patch = ChatPatch {
            vendor_session_id: Some("thread".into()),
            process_state: Some(process_state),
            ..Default::default()
        };
        db.chats.update(&chat.id, &patch)?;
        Ok(chat.id)
    });
    let id = id.await.unwrap();
    (db, id)
}

/// Warms the chat up and checks whether that restored the whole history or left
/// the socket resume that follows to answer its first window from the pages.
async fn assert_warm_up(client: &RouteClient, id: &str, query: &str, restores: bool, case: &str) {
    client
        .data(&format!("POST /api/chats/{id}/resume?{query}"), "")
        .await;
    let chat = &client.ctx.chat;
    assert_eq!(chat.chat_manager.is_chat_loaded(id), restores, "{case}");
    let request = JsonRpcRequest {
        jsonrpc: "2.0".into(),
        id: Some(RequestId::Number(1)),
        method: "session/resume".into(),
        params: Some(
            json!({"sessionId":id, "cwd":"/tmp", "replayFrom":{"type":"start"},
            "_meta":{"_mainframe.dev":{"window":{"turns":10}}}}),
        ),
    };
    let options = ResumeOptions {
        windowed_history: true,
        ..Default::default()
    };
    let hub = &chat.facade_hub;
    let window = hub.adapter_window_resume(&chat.chat_manager, &request, options, None);
    assert_eq!(window.await.is_none(), restores, "{case}");
}

#[tokio::test]
async fn the_warm_up_leaves_only_an_idle_pageable_chat_to_the_first_window() {
    let working = Some(ProcessState::Working);
    for (case, query, declines, process_state, restores) in [
        ("uncached open", WINDOW, false, None, false),
        ("no first window asked", FULL, false, None, true),
        ("adapter will not page", WINDOW, true, None, true),
        ("working chat", WINDOW, false, working, true),
    ] {
        let directory = tempfile::tempdir().unwrap();
        let (db, id) = chat_on(directory.path(), process_state).await;
        let history = Arc::new(StubHistory {
            declines,
            ..history()
        });
        let client = daemon(&db, &directory.path().join("data"), Arc::clone(&history)).await;
        assert_warm_up(&client, &id, query, restores, case).await;
        if declines {
            assert_eq!(history.loads(), 1, "the warm-up read the history once");
        }
        client.ctx.chat.chat_manager.dispose();
    }
}

#[tokio::test]
async fn a_chat_with_a_current_snapshot_keeps_the_full_warm_up() {
    let directory = tempfile::tempdir().unwrap();
    let source = directory.path().join("thread.jsonl");
    std::fs::write(&source, "{}\n").unwrap();
    let history = || {
        Arc::new(StubHistory {
            source: Some(source.clone()),
            ..history()
        })
    };
    let data = directory.path().join("data");
    let (db, id) = chat_on(directory.path(), None).await;
    let first = daemon(&db, &data, history()).await;
    assert_warm_up(&first, &id, FULL, true, "first run").await;
    let snapshot = data.join("cache/history").join(format!("{id}.json"));
    let written = async {
        while !snapshot.exists() {
            tokio::task::yield_now().await;
        }
    };
    let written = tokio::time::timeout(std::time::Duration::from_secs(5), written).await;
    written.expect("the full load wrote its snapshot");
    first.ctx.chat.chat_manager.dispose();

    let restarted = daemon(&db, &data, history()).await;
    assert_warm_up(&restarted, &id, WINDOW, true, "after a restart").await;
    restarted.ctx.chat.chat_manager.dispose();
}
