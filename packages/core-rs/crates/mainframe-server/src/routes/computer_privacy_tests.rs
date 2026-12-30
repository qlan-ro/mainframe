//! An agent looks at the screen and types a secret, then every place that
//! could keep or pass on either is searched for both.

use std::io::Write;
use std::path::Path;
use std::sync::{Arc, Mutex};

use mainframe_computer::fake::image_base64;
use mainframe_types::chat::ChatMessage;
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::sync::LockExt as _;
use serde_json::{Value, json};

use super::tests::Daemon;
use crate::chat_test_support::{StubAdapter, StubHistory};
use crate::ctx::AppCtx;
use crate::db::Db;
use crate::routes::route_test_support::{create_chat, new_chat};

const TYPED: &str = "correct-horse-battery";
const LOOKED: &str = "Looked at Notes";
const ACTED: &str = "Typed text, pressed Save in Notes";

#[derive(Clone, Default)]
struct Log(Arc<Mutex<Vec<u8>>>);

impl Write for Log {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock_recover().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// The image is searched for in the middle: encodings of whole files and
/// base64 of a longer text both keep a run of it.
fn assert_private(place: &str, bytes: &[u8]) {
    let image = image_base64();
    let raw = mainframe_computer::fake::IMAGE_BYTES;
    for needle in [TYPED.as_bytes(), &image.as_bytes()[12..40], &raw[8..30]] {
        let found = bytes.windows(needle.len()).any(|window| window == needle);
        assert!(!found, "{place} holds {}", String::from_utf8_lossy(needle));
    }
}

fn assert_private_files(folder: &Path) -> usize {
    let mut files = 0;
    for entry in std::fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            files += assert_private_files(&path);
        } else if path.is_file() {
            assert_private(&path.to_string_lossy(), &std::fs::read(&path).unwrap());
            files += 1;
        }
    }
    files
}

/// `reply` as Claude writes it into its own transcript.
fn claude_content(reply: &Value) -> Vec<Value> {
    let blocks = reply["content"].as_array().unwrap().iter();
    blocks
        .map(|block| match block["type"].as_str() {
            Some("image") => json!({ "type": "image", "source": {
                "type": "base64", "media_type": block["mimeType"], "data": block["data"] } }),
            _ => block.clone(),
        })
        .collect()
}

/// The turn as the real Claude parser reads it back.
async fn history(look: &Value, args: &Value, acted: &Value) -> Vec<ChatMessage> {
    let record = |n: usize, kind: &str, content: Value| {
        let message = json!({ "id": format!("m{n}"), "role": kind, "content": content });
        let time = format!("2026-12-23T07:00:0{n}.000Z");
        json!({ "type": kind, "uuid": format!("u{n}"), "timestamp": time, "sessionId": "s",
            "message": message, "toolUseResult": content })
    };
    let call = |id: &str, name: &str, input: &Value| {
        let name = format!("mcp__mainframe__{name}");
        json!([{ "type": "tool_use", "id": id, "name": name, "input": input }])
    };
    let result = |id: &str, reply: &Value| json!([{ "type": "tool_result", "tool_use_id": id, "content": claude_content(reply) }]);
    let lines = [
        record(
            1,
            "user",
            json!([{ "type": "text", "text": "Test the app" }]),
        ),
        record(2, "assistant", call("t1", "computer_observe", &json!({}))),
        record(3, "user", result("t1", look)),
        record(4, "assistant", call("t2", "computer_act", args)),
        record(5, "user", result("t2", acted)),
        record(
            6,
            "assistant",
            json!([{ "type": "text", "text": "It works" }]),
        ),
    ];
    let dir = tempfile::tempdir().unwrap();
    let text: String = lines.iter().map(|line| format!("{line}\n")).collect();
    assert!(text.contains(TYPED) && text.contains(&image_base64()));
    std::fs::write(dir.path().join("s.jsonl"), text).unwrap();
    let folder = dir.path().to_string_lossy();
    let history = mainframe_adapter_claude::history::load_history_in_dir("s", &folder).await;
    history.unwrap()
}

fn context(folder: &Path) -> Arc<AppCtx> {
    let path = folder.join("mainframe.db");
    let db = Db::spawn(move || mainframe_db::DatabaseManager::open(&path)).unwrap();
    let ctx = AppCtx::test_builder(db, folder.to_owned()).build();
    Arc::new(ctx.unwrap())
}

#[tokio::test]
async fn neither_the_screen_nor_typed_text_is_kept_or_passed_on() {
    let log = Log::default();
    let writer = log.clone();
    let subscriber = tracing_subscriber::fmt()
        .with_max_level(tracing::Level::TRACE)
        .with_writer(move || writer.clone())
        .finish();
    let _capture = tracing::subscriber::set_default(subscriber);

    let folder = tempfile::tempdir().unwrap();
    let ctx = context(folder.path());
    let live = StubAdapter::live("claude");
    ctx.core.adapter_registry.register(live);
    let daemon = Daemon::start(ctx.clone()).await;
    // Only a chat in the middle of a turn may ask.
    let chats = &ctx.chat.chat_manager;
    let sent = chats.send_message(&daemon.chat, "Test the app", None, None);
    sent.await.unwrap();
    let mut events = ctx.core.broadcast.subscribe();
    let service = &ctx.chat.orchestration;
    let token = service.issue_launch(&daemon.chat, "session").await.token;

    // The model gets both.
    let app = json!({ "app": "com.apple.Notes", "mode": "seeAndControl" });
    let asked = daemon.tool(token.expose(), "computer_request_app", app);
    assert_eq!(asked.await["structuredContent"]["state"], "active");
    let look = daemon
        .tool(token.expose(), "computer_observe", json!({ "image": true }))
        .await;
    assert_eq!(look["content"][1]["data"], image_base64());
    let text = look["content"][0]["text"].as_str().unwrap();
    let observation = text.split_once("observationId: ").unwrap().1;
    let args = json!({ "observationId": observation.lines().next(), "actions": [
        { "kind": "setText", "element": "e2", "text": TYPED },
        { "kind": "press", "element": "e1" },
    ], "image": true });
    let acted = daemon
        .tool(token.expose(), "computer_act", args.clone())
        .await;
    assert_eq!(acted["content"][1]["data"], image_base64());
    let invalid = json!({ "observationId": "o1", "actions": [{ "kind": TYPED }] });
    daemon.tool(token.expose(), "computer_act", invalid).await;

    // The display layer, in the form every client is sent.
    let messages = history(&look, &args, &acted).await;
    let display = mainframe_display::display_pipeline::prepare_messages_for_client(&messages, None);
    let sent = serde_json::to_string(&mainframe_acp::encode(&display)).unwrap();
    for (place, text) in [
        ("messages", serde_json::to_string(&messages).unwrap()),
        ("acp", sent),
    ] {
        assert_private(place, text.as_bytes());
        assert!(
            text.contains(LOOKED) && text.contains(ACTED),
            "{place}: {text}"
        );
    }

    // What a branch share, a session move and another agent read of the chat.
    let (chat, reader) = reload(&daemon, messages.clone()).await;
    let shared = crate::routes::branch_sources::project_rows(&messages, false);
    let shared = serde_json::to_string(&shared.rows).unwrap();
    assert_private("relay", shared.as_bytes());
    let route = format!("GET /api/chats/{chat}/move/conversation");
    let moved = daemon.client.data(&route, "").await.to_string();
    assert_private("session move", moved.as_bytes());
    assert!(moved.contains("It works"), "{moved}");
    let read = json!({ "chatId": chat, "view": "activity" });
    let read = daemon.tool(&reader, "chat_read", read).await.to_string();
    assert_private("chat_read", read.as_bytes());
    assert!(read.contains(LOOKED) && read.contains(ACTED), "{read}");
    for path in ["t1", "t1/images/0", "t2"] {
        let route = format!("GET /api/chats/{chat}/tool-result/{path}");
        let (_, body) = daemon.client.send(&route, "").await;
        assert_private(&route, body.to_string().as_bytes());
    }

    // Notifications, phones and the WebSocket all start from these events.
    let mut heard = 0;
    while let Ok(event) = events.try_recv() {
        assert_private("event", serde_json::to_string(&event).unwrap().as_bytes());
        heard += 1;
    }
    assert!(heard > 0);
    // The database, its journal and every cache beside it.
    assert!(assert_private_files(folder.path()) > 0);
    let log = log.0.lock_recover().clone();
    assert_private("log", &log);
    assert!(String::from_utf8_lossy(&log).contains("computer_act"));
}

/// A chat whose history is `messages`, as after a restart, and the credential
/// of another chat in its project.
async fn reload(daemon: &Daemon, messages: Vec<ChatMessage>) -> (String, String) {
    let ctx = &daemon.client.ctx;
    let history = Arc::new(StubHistory::new(vec![messages]));
    let adapter = StubAdapter::with_history("claude", history);
    ctx.core.adapter_registry.register(adapter);
    let chat = new_chat(&daemon.project);
    let patch = ChatPatch {
        vendor_session_id: Some("native".into()),
        ..Default::default()
    };
    // Written past the chat manager, which must load it.
    let written = ctx.core.db.call(move |db| {
        let id = db.chats.create(&chat)?.id;
        db.chats.update(&id, &patch)?;
        Ok(id)
    });
    let chat = written.await.unwrap();
    let reader = create_chat(ctx, new_chat(&daemon.project)).await;
    let service = &ctx.chat.orchestration;
    let launch = service.issue_launch(&reader.id, "reader").await;
    (chat, launch.token.expose().to_owned())
}
