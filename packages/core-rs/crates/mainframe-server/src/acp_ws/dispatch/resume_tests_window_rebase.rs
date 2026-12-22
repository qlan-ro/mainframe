//! A first window read from adapter pages counts its ordinals against the
//! newest pages only: here a 20-message list, against a compacted history of
//! about 160 messages that holds the same tail. Once that history loads, the
//! attached stream is rebased onto it, so later pages, deltas and trims count
//! the same ordinals the chat does.
use super::*;
use crate::Db;
use crate::acp_ws::ports::ManagerPorts;
use crate::chat_test_support::{StubAdapter, StubHistory};
use mainframe_chat::chat_surface::{ChatSurface, ChatSurfaceEvent};
use mainframe_types::chat::ChatMessage;
use mainframe_types::display::DisplayMessage;

const MESSAGES: usize = 160;
const PAGE: usize = 20;

fn raw(id: &str, kind: &str, content: Value) -> ChatMessage {
    serde_json::from_value(json!({"id": id, "chatId": "c", "type": kind,
        "timestamp": "2026-11-30T00:00:00Z", "content": content}))
    .unwrap()
}

fn text(n: usize, kind: &str) -> ChatMessage {
    raw(
        &format!("m{n}"),
        kind,
        json!([{"type": "text", "text": format!("message {n}")}]),
    )
}

/// Turns of a user message and a reply, with a compaction early on and a
/// delegated task whose card sits before the window and whose result is the
/// newest prompt. `ending` names the newest reply.
fn history(ending: &str) -> Vec<ChatMessage> {
    let mut all: Vec<ChatMessage> = (0..MESSAGES)
        .map(|n| text(n, if n % 2 == 0 { "user" } else { "assistant" }))
        .collect();
    all[3] = raw("m3", "system", json!([{"type": "compaction"}]));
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
    all[MESSAGES - 2] = raw(
        &format!("m{}", MESSAGES - 2),
        "user",
        json!([{"type": "text", "text": "<mainframe-task-result task=\"task_1\" chat=\"chat_2\" status=\"completed\">done</mainframe-task-result>"}]),
    );
    all[MESSAGES - 1] = raw(
        &format!("m{}", MESSAGES - 1),
        "assistant",
        json!([{"type": "text", "text": ending}]),
    );
    all
}

/// Newest page first, each oldest first.
fn pages(all: Vec<ChatMessage>) -> Vec<Vec<ChatMessage>> {
    let mut pages: Vec<Vec<ChatMessage>> = all.chunks(PAGE).map(<[_]>::to_vec).collect();
    pages.reverse();
    pages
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
    let history = Arc::new(StubHistory::new(pages(history("the end"))));
    ctx.core
        .adapter_registry
        .register(StubAdapter::with_history("claude", history));
    let path = directory.path().to_string_lossy().into_owned();
    let chat_id = ctx
        .core
        .db
        .call(move |db| {
            let project = db.projects.create(&path, None)?;
            let chat = db.chats.create(&mainframe_types::chat::NewChat {
                project_id: project.id,
                adapter_id: "claude".into(),
                ..Default::default()
            })?;
            db.chats.update(
                &chat.id,
                &mainframe_types::chat_patch::ChatPatch {
                    vendor_session_id: Some("session".into()),
                    ..Default::default()
                },
            )?;
            Ok(chat.id)
        })
        .await
        .unwrap();
    (ctx, chat_id, directory)
}

/// The desktop's first resume: a window of the newest turns.
fn window_request(chat_id: &str) -> JsonRpcRequest {
    let mut request = resume_request(1, chat_id);
    request.params.as_mut().unwrap()["_meta"] =
        json!({ "_mainframe.dev": { "window": { "turns": 6 } } });
    request
}

fn update_id(frame: &Value) -> Option<&str> {
    let update = &frame["params"]["update"];
    update["messageId"]
        .as_str()
        .or_else(|| update["toolCallId"].as_str())
}

/// The item each `session/update` frame names, in order, once each.
fn named(frames: &[Value]) -> Vec<String> {
    let mut ids: Vec<String> = Vec::new();
    for frame in frames {
        if frame["method"] == json!("session/update")
            && let Some(id) = update_id(frame)
            && !ids.iter().any(|seen| seen == id)
        {
            ids.push(id.to_owned());
        }
    }
    ids
}

fn floor_of(result: &Value) -> String {
    result["_meta"]["_mainframe.dev"]["history"]["floorItemId"]
        .as_str()
        .or_else(|| result["floorItemId"].as_str())
        .unwrap_or_else(|| panic!("a floor in {result}"))
        .to_owned()
}

/// The result's turn link on each frame naming the task result, in order.
fn result_links(frames: &[Value]) -> Vec<Value> {
    let result = format!("m{}", MESSAGES - 2);
    frames
        .iter()
        .filter(|frame| update_id(frame).is_some_and(|id| id.contains(&result)))
        .map(|frame| {
            frame["params"]["update"]["_meta"]["_mainframe.dev"]["turn"]["absorbedBy"].clone()
        })
        .collect()
}

async fn snapshot(ctx: &AppCtx, chat_id: &str) -> Vec<DisplayMessage> {
    ctx.chat
        .chat_manager
        .get_resume_snapshot(chat_id)
        .await
        .messages
}

fn revision(
    chat_id: &str,
    full: bool,
    messages: Vec<DisplayMessage>,
    changed: &[usize],
) -> ChatSurfaceEvent {
    ChatSurfaceEvent::DisplayRevision {
        chat_id: chat_id.to_owned(),
        delta: mainframe_display::DisplayDelta {
            full,
            changes: changed.iter().map(|&n| (n, messages[n].clone())).collect(),
            len: messages.len(),
            snapshot: mainframe_display::DisplaySnapshot::new(messages),
            stats: mainframe_display::ProjectionStats::default(),
        },
        streaming: None,
    }
}

/// `message` with its text replaced (an assistant reply that grew).
fn retexted(message: &DisplayMessage, to: &str) -> DisplayMessage {
    let mut value = serde_json::to_value(message).unwrap();
    value["content"][0]["text"] = json!(to);
    serde_json::from_value(value).unwrap()
}

/// A new message after `messages`: a copy of the newest prompt as `id`.
fn appended(messages: &[DisplayMessage], id: &str) -> DisplayMessage {
    let mut value = serde_json::to_value(&messages[messages.len() - 2]).unwrap();
    value["id"] = json!(id);
    value["content"][0]["text"] = json!("a new prompt");
    serde_json::from_value(value).unwrap()
}

type Rx = tokio::sync::mpsc::UnboundedReceiver<String>;

/// A connection that negotiated and opted into windowed history.
fn connect(ctx: &AppCtx) -> (Arc<crate::acp_ws::facade_conn::FacadeConnection>, Rx) {
    let (_id, connection, rx) = ctx.chat.facade_hub.register("claude".into());
    connection.mark_negotiated();
    connection.mark_windowed_history_opted_in();
    (connection, rx)
}

/// The item ids of the whole history's containers from the one holding `floor`.
fn tail_ids(messages: &[DisplayMessage], floor: &str) -> Vec<String> {
    let containers = mainframe_acp::encoder::encode_containers(messages, None);
    let start = containers
        .iter()
        .position(|items| items.iter().any(|item| item.id() == floor))
        .expect("the floor is in the whole history");
    containers[start..]
        .iter()
        .flatten()
        .map(|item| item.id().to_owned())
        .collect()
}

async fn call(
    ctx: &Arc<AppCtx>,
    connection: &Arc<crate::acp_ws::facade_conn::FacadeConnection>,
    rx: &mut tokio::sync::mpsc::UnboundedReceiver<String>,
    method: &str,
    params: Value,
) -> (Value, Vec<Value>) {
    let daemon = mainframe_acp::DaemonInfo {
        version: "test".into(),
        heartbeat_interval_ms: 15000,
        scratch_root: None,
    };
    let text = json!({"jsonrpc": "2.0", "id": 7, "method": method, "params": params}).to_string();
    assert!(
        crate::acp_ws::dispatch::handle_inbound(&text, &daemon, ctx, connection)
            .await
            .is_none()
    );
    let frames = drain(rx).await;
    let reply = frames
        .iter()
        .find(|frame| frame["id"] == json!(7))
        .expect("a reply")
        .clone();
    (reply, frames)
}

#[path = "resume_tests_window_rebase_flow.rs"]
mod flow;

#[path = "resume_tests_window_rebase_race.rs"]
mod race;
