//! A first window read from adapter pages stamps only what its pages hold. A
//! task result whose card sits before the window goes out unlinked, and the
//! full load behind the reply re-sends its stamp with the link
//! (`complete_history` → `FacadeHub::restamp_window`).
use super::*;
use crate::Db;
use crate::acp_ws::ports::ManagerPorts;
use crate::chat_test_support::{StubAdapter, StubHistory};
use mainframe_types::chat::ChatMessage;

fn raw(id: &str, kind: &str, content: Value) -> ChatMessage {
    serde_json::from_value(json!({"id": id, "chatId": "c", "type": kind,
        "timestamp": "2026-11-30T00:00:00Z", "content": content}))
    .unwrap()
}

fn text(n: usize) -> ChatMessage {
    raw(
        &format!("m{n}"),
        "user",
        json!([{"type": "text", "text": format!("message {n}")}]),
    )
}

/// 60 messages in three pages, newest first: a delegated task's card early in
/// the oldest page, and its result as the newest message.
fn pages() -> Vec<Vec<ChatMessage>> {
    let mut all: Vec<ChatMessage> = (0..60).map(text).collect();
    all[5] = raw(
        "m5",
        "assistant",
        json!([{"type": "tool_use", "id": "d1", "name": "mcp__mainframe__delegate_task",
            "input": {"task": "x"}}]),
    );
    all[6] = raw(
        "m6",
        "tool_result",
        json!([{"type": "tool_result", "toolUseId": "d1",
            "content": r#"{"taskId": "task_1", "childChatId": "chat_2"}"#, "isError": false}]),
    );
    all[59] = raw(
        "m59",
        "user",
        json!([{"type": "text", "text": "<mainframe-task-result task=\"task_1\" chat=\"chat_2\" status=\"completed\">done</mainframe-task-result>"}]),
    );
    (0..3)
        .map(|page| all[(2 - page) * 20..(3 - page) * 20].to_vec())
        .collect()
}

async fn context() -> (Arc<AppCtx>, String, tempfile::TempDir) {
    let directory = tempfile::tempdir().unwrap();
    let db = Db::spawn(|| mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:")))
        .unwrap();
    let ctx = Arc::new(
        AppCtx::test_builder(db, directory.path().join("data"))
            .build()
            .unwrap(),
    );
    let history = Arc::new(StubHistory::new(pages()));
    ctx.core
        .adapter_registry
        .register(StubAdapter::with_history("codex", history));
    let path = directory.path().to_string_lossy().into_owned();
    let chat_id = ctx
        .core
        .db
        .call(move |db| {
            let project = db.projects.create(&path, None)?;
            let chat = db.chats.create(&mainframe_types::chat::NewChat {
                project_id: project.id,
                adapter_id: "codex".into(),
                ..Default::default()
            })?;
            db.chats.update(
                &chat.id,
                &mainframe_types::chat_patch::ChatPatch {
                    vendor_session_id: Some("thread".into()),
                    ..Default::default()
                },
            )?;
            Ok(chat.id)
        })
        .await
        .unwrap();
    (ctx, chat_id, directory)
}

/// The `absorbedBy` each frame naming the result carries, in order.
fn result_links(frames: &[Value]) -> Vec<Value> {
    frames
        .iter()
        .filter(|frame| frame["method"] == json!("session/update"))
        .filter(|frame| {
            frame["params"]["update"]["messageId"]
                .as_str()
                .is_some_and(|id| id.contains("m59"))
        })
        .map(|frame| {
            frame["params"]["update"]["_meta"]["_mainframe.dev"]["turn"]["absorbedBy"].clone()
        })
        .collect()
}

#[tokio::test]
async fn a_link_outside_the_first_window_is_patched_once_the_full_history_loads() {
    let (ctx, chat_id, _directory) = context().await;
    let (_id, connection, mut rx) = ctx.chat.facade_hub.register("codex".into());
    connection.mark_windowed_history_opted_in();
    let mut request = resume_request(1, &chat_id);
    request.params.as_mut().unwrap()["_meta"] =
        json!({ "_mainframe.dev": { "window": { "turns": 10 } } });
    let ports = Arc::new(ManagerPorts::new(Some(Arc::clone(&ctx.chat.chat_manager))));

    start_resume(request, &ctx, &connection, ports);
    let mut frames = drain(&mut rx).await;
    while !ctx.chat.chat_manager.is_chat_loaded(&chat_id) {
        tokio::task::yield_now().await;
    }
    frames.extend(drain(&mut rx).await);

    let card_sent = frames
        .iter()
        .any(|frame| frame["params"]["update"]["toolCallId"] == json!("d1"));
    assert!(!card_sent, "the card sits before the window");
    assert_eq!(
        result_links(&frames),
        vec![Value::Null, json!(["d1"])],
        "sent unlinked, then re-stamped with its card's call"
    );
    ctx.chat.chat_manager.dispose();
}
