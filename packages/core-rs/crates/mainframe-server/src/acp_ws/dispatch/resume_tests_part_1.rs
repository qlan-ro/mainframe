use mainframe_acp::resume::{BoxFuture, ResumeSnapshot};
use mainframe_types::acp::jsonrpc::RequestId;
use serde_json::{Value, json};
use tokio::sync::mpsc;

use super::*;
use crate::ctx::AppCtx;

/// A snapshot that panics — the only way to drive the `JoinError` path from
/// outside the spawned task.
struct PanickingPort;

impl ResumePort for PanickingPort {
    fn resume_snapshot<'a>(&'a self, _session_id: &'a str) -> BoxFuture<'a, ResumeSnapshot> {
        Box::pin(async { panic!("resume snapshot blew up") })
    }

    fn is_running(&self, _session_id: &str) -> bool {
        false
    }
}

/// A resume that completes: an empty transcript still seeds the stream and
/// sends its reply.
struct EmptyPort;

impl ResumePort for EmptyPort {
    fn resume_snapshot<'a>(&'a self, _session_id: &'a str) -> BoxFuture<'a, ResumeSnapshot> {
        Box::pin(async {
            ResumeSnapshot {
                messages: Vec::new(),
                streaming: None,
                pending: Vec::new(),
            }
        })
    }

    fn is_running(&self, _session_id: &str) -> bool {
        false
    }
}

/// The chat most resumes here target: `chat-1`, stored on the `mock-cli`
/// profile their connections register, so the post-claim recheck finds it.
async fn mock_chat_ctx() -> Arc<AppCtx> {
    let ctx = AppCtx::test_ctx();
    ctx.core
        .db
        .call(|db| {
            let project = db.projects.create("/tmp", None)?;
            db.connection().execute(
                "INSERT INTO chats (id, adapter_id, project_id, status, created_at, updated_at) \
                 VALUES ('chat-1', 'mock-cli', ?, 'active', '', '')",
                [&project.id],
            )?;
            Ok(())
        })
        .await
        .expect("store chat-1");
    ctx
}

/// A full-history resume, the shape Mainframe's own clients send.
fn resume_request(id: i64, session_id: &str) -> JsonRpcRequest {
    JsonRpcRequest {
        jsonrpc: "2.0".into(),
        id: Some(RequestId::Number(id)),
        method: "session/resume".into(),
        params: Some(json!({
            "sessionId": session_id,
            "cwd": "/tmp",
            "replayFrom": { "type": "start" },
        })),
    }
}

/// Every frame the connection has to send, up to a quiet window — a resume
/// failure's frames all leave in one burst once the panic unwinds.
async fn drain(rx: &mut mpsc::UnboundedReceiver<String>) -> Vec<Value> {
    let mut frames = Vec::new();
    while let Ok(Some(text)) =
        tokio::time::timeout(std::time::Duration::from_millis(250), rx.recv()).await
    {
        frames.push(serde_json::from_str(&text).expect("a JSON frame"));
    }
    frames
}

fn resyncs(frames: &[Value]) -> usize {
    frames
        .iter()
        .filter(|frame| frame["method"] == json!("_mainframe.dev/resync"))
        .count()
}

fn internal_errors(frames: &[Value]) -> usize {
    frames
        .iter()
        .filter(|frame| frame["error"]["code"] == json!(-32603))
        .count()
}

async fn next_frame(rx: &mut mpsc::UnboundedReceiver<String>) -> Value {
    let text = tokio::time::timeout(std::time::Duration::from_secs(30), rx.recv())
        .await
        .expect("a frame within 30s")
        .expect("the connection channel outlives the resume");
    serde_json::from_str(&text).expect("a JSON frame")
}

/// Without a reply the client's promise hangs to its own 30s deadline, and
/// nothing else recovers: heartbeats are connection-level, so the watchdog
/// sees no gap, and a first attach has not attached yet, so the client's gap
/// resume returns early.
#[tokio::test]
async fn a_panicked_resume_settles_the_promise_and_asks_for_a_resync() {
    let ctx = mock_chat_ctx().await;
    let (_client_id, connection, mut rx) = ctx.chat.facade_hub.register("mock-cli".to_string());
    connection.mark_notifications_opted_in();

    start_resume(
        resume_request(7, "chat-1"),
        &ctx,
        &connection,
        Arc::new(PanickingPort),
    );

    let reply = next_frame(&mut rx).await;
    assert_eq!(reply["id"], json!(7));
    assert_eq!(reply["error"]["code"], json!(-32603));

    let resync = next_frame(&mut rx).await;
    assert_eq!(resync["method"], json!("_mainframe.dev/resync"));
    assert_eq!(resync["params"]["sessionId"], json!("chat-1"));

    assert!(
        !connection.is_attached("chat-1"),
        "a claim that never reached a seeded stream is dropped"
    );
}
/// The reply follows the replay, so a delivery that dies after it has only
/// the follow-up frames left: the client holds a correct reply and stream,
/// and gets the resync but no second response for that id.
#[tokio::test]
async fn a_failure_after_the_reply_asks_for_a_resync_only() {
    let ctx = AppCtx::test_ctx();
    let (_client_id, connection, mut rx) = ctx.chat.facade_hub.register("mock-cli".to_string());
    connection.mark_notifications_opted_in();
    ctx.chat.facade_hub.attach(&connection, "chat-1");

    fail_resume(ResumeFailure {
        connection: &connection,
        request_id: Some(RequestId::Number(7)),
        session_id: Some("chat-1"),
        replied: true,
        cause: "the delivery task panicked".to_string(),
    });

    let resync = next_frame(&mut rx).await;
    assert_eq!(resync["method"], json!("_mainframe.dev/resync"));
    assert!(resync.get("id").is_none(), "a notification answers nobody");
    assert!(
        rx.try_recv().is_err(),
        "the reply already went out; a second response for that id could only be dropped"
    );
    assert!(
        connection.is_attached("chat-1"),
        "the seeded stream is the one the client is reading"
    );
}

/// What each frame is, in ACP terms: `update:<kind>`, `reply`, or a method.
fn frame_kind(frame: &Value) -> String {
    match frame["method"].as_str() {
        Some("session/update") => format!(
            "update:{}",
            frame["params"]["update"]["sessionUpdate"]
                .as_str()
                .unwrap_or("?")
        ),
        Some(method) => method.to_string(),
        None => "reply".to_string(),
    }
}

/// ACP's resume order: history, one `replay_complete` only when `replayFrom`
/// asked for history, the current state, then the reply. Mainframe's
/// follow-ups come after the reply, and only for a connection that opted into
/// them. Absent and null `replayFrom` send no history at all.
#[tokio::test]
async fn a_resume_follows_acp_order_with_and_without_history() {
    let cases = [
        (json!({ "type": "start" }), true),
        (Value::Null, false),
        (json!("absent"), false),
    ];
    for (cursor, history) in cases {
        for opted_in in [false, true] {
            let ctx = mock_chat_ctx().await;
            let (_id, connection, mut rx) = ctx.chat.facade_hub.register("mock-cli".to_string());
            if opted_in {
                connection.mark_notifications_opted_in();
            }
            let mut request = resume_request(1, "chat-1");
            let params = request
                .params
                .as_mut()
                .and_then(Value::as_object_mut)
                .unwrap();
            if cursor == json!("absent") {
                params.remove("replayFrom");
            } else {
                params.insert("replayFrom".into(), cursor.clone());
            }
            start_resume(request, &ctx, &connection, Arc::new(EmptyPort));

            let kinds: Vec<String> = drain(&mut rx).await.iter().map(frame_kind).collect();
            let mut expected = vec!["update:state_update", "reply"];
            if history {
                expected.insert(0, "update:replay_complete");
            }
            if opted_in {
                expected.push("_mainframe.dev/queue_state");
            }
            assert_eq!(kinds, expected, "history: {history}, opted in: {opted_in}");
            assert!(
                connection.is_active("chat-1"),
                "the reply makes the session active"
            );
        }
    }
}

/// A delivery that never replied (the snapshot itself panicked) sends no
/// `replay_complete`: there is no replay for it to close.
#[tokio::test]
async fn a_failure_before_the_reply_sends_no_replay_complete() {
    let ctx = mock_chat_ctx().await;
    let (_client_id, connection, mut rx) = ctx.chat.facade_hub.register("mock-cli".to_string());
    start_resume(
        resume_request(7, "chat-1"),
        &ctx,
        &connection,
        Arc::new(PanickingPort),
    );

    let frames = drain(&mut rx).await;
    assert!(
        !frames
            .iter()
            .any(|f| frame_kind(f) == "update:replay_complete"),
        "no replay was sent, so none is closed: {frames:?}"
    );
    assert!(!connection.is_active("chat-1"));
}

/// The client answers every resync with a full reattach, so a resume that
/// panics repeatably on the same stored transcript would loop at round-trip
/// speed, reloading the transcript every iteration.
#[tokio::test]
async fn a_repeatedly_failing_resume_asks_for_one_resync_only() {
    let ctx = mock_chat_ctx().await;
    let (_client_id, connection, mut rx) = ctx.chat.facade_hub.register("mock-cli".to_string());
    connection.mark_notifications_opted_in();

    for id in [1, 2] {
        start_resume(
            resume_request(id, "chat-1"),
            &ctx,
            &connection,
            Arc::new(PanickingPort),
        );
    }
    let frames = drain(&mut rx).await;

    assert_eq!(resyncs(&frames), 1, "only the first failure asks again");
    assert_eq!(internal_errors(&frames), 2, "both promises still settle");
}
