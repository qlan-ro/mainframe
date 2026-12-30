//! A release changes nothing a client receives. The chat is built the way the
//! daemon builds one: real sends, adapter events through the session sink,
//! and a provider-switch divider, all projected by the production
//! `IncrementalProjector` through the live emission path. It carries prompt
//! and tool-result images (the projector's parked containers), a sub-agent
//! with a nested tool call, tool timing patches and turn-duration markers.
//! The display rebuilt after the release, and its ACP encoding, must equal the
//! incremental one; so must the display after an append that lands while the
//! chat is released.

use super::super::segment_fake::{native, segment};
use super::*;
use crate::chat_manager::ProcessedAttachments;
use mainframe_display::incremental::IncrementalProjector;
use mainframe_display::{DisplayProjector as _, ProjectionInput, RawChange};
use mainframe_types::adapter::SessionResult;
use mainframe_types::display::ToolCategories;
use mainframe_types::segment::{SegmentKind, SegmentLayout};
use serde_json::{Value, json};

#[path = "chat_manager_tests_display_release_tasks.rs"]
mod tasks;

use tasks::{create_task, task_item, update_subject};

fn blocks(value: Value) -> Vec<MessageContent> {
    serde_json::from_value(value).unwrap()
}

/// A deterministic base64 payload of `len` bytes.
fn payload(seed: u8, len: usize) -> String {
    let bytes: Vec<u8> = (0..len).map(|n| (n as u8).wrapping_mul(seed)).collect();
    mainframe_types::base64_data::encode(&bytes)
}

fn image(seed: u8) -> Value {
    json!({ "mediaType": "image/png", "data": payload(seed, 4_096) })
}

fn ok_result() -> SessionResult {
    SessionResult {
        cut_off: None,
        total_cost_usd: Some(0.0),
        usage: None,
        context_tokens: None,
        subtype: Some("success".into()),
        result: None,
        is_error: Some(false),
    }
}

fn divider() -> ChatMessage {
    let mut layout = SegmentLayout {
        moved: None,
        segments: vec![
            segment("s0", 0, "ns_c", SegmentKind::Initial),
            segment("s1", 1, "ns_x", SegmentKind::ProviderSwitch),
        ],
        natives: vec![
            native("ns_c", "claude", Some("sess-1")),
            native("ns_x", "codex", None),
        ],
        handoffs: vec![],
    };
    layout.segments[1].closed_at = None;
    crate::segments::divider::divider_for("c1", &layout, "s1", &|id: &str| id.to_string()).unwrap()
}

fn active_sink(mgr: &ChatManager) -> Arc<dyn SessionSink> {
    let session = mgr.get_session_for_chat("c1").unwrap();
    mgr.event_handler
        .build_sink("c1", Some(session.id().into()))
}

/// "c1" after three live turns separated by a provider switch, idle since.
async fn live_chat() -> (ChatManager, Arc<Surface>) {
    let mut chat = test_chat("c1");
    chat.vendor_session_id = Some("sess-1".into());
    let mut deps = FakeDeps::with_chats(vec![chat.clone()]);
    Arc::get_mut(&mut deps).unwrap().adapters.projector_factory =
        Some(|| Box::new(IncrementalProjector::new()));
    *deps.adapters.tool_categories.lock().unwrap() = Some(ToolCategories {
        subagent: HashSet::from(["Task".to_string()]),
        hidden: Default::default(),
        explore: Default::default(),
        progress: HashSet::from(["TaskCreate".into(), "TaskUpdate".into()]),
    });
    *deps.workspace.attachments.lock().unwrap() = Some(ProcessedAttachments {
        message_content: blocks(
            json!([{ "type": "image", "mediaType": "image/png", "data": payload(3, 4_096) }]),
        ),
        ..Default::default()
    });
    let surface = Arc::new(Surface::default());
    let mgr = ChatManager::new(deps).with_chat_surface(surface.clone());
    mgr.dispose();
    let session = FakeSession::with_activity(true, Some(now_ms() - 60 * MINUTE));
    mgr.shared.active_chats.insert(
        "c1".into(),
        Arc::new(Mutex::new(ActiveChat::new(chat, Some(session)))),
    );
    mgr.shared.messages.lock().unwrap().pin("c1");
    mgr.shared.messages.lock().unwrap().set("c1", Vec::new());
    let sink = active_sink(&mgr);
    first_turn_and_switch(&mgr, sink.as_ref()).await;
    create_task(&mgr, sink.as_ref()).await;
    images_and_a_subagent(&mgr, sink.as_ref()).await;
    (mgr, surface)
}

/// A plain turn, then the provider switch's divider.
async fn first_turn_and_switch(mgr: &ChatManager, sink: &dyn SessionSink) {
    mgr.send_message("c1", "first question", None, None)
        .await
        .unwrap();
    sink.on_message(
        blocks(json!([{ "type": "text", "text": "first answer" }])),
        None,
    );
    sink.on_result(ok_result());

    mgr.shared.messages.lock().unwrap().append("c1", divider());
    mgr.event_handler.emit_display("c1");
}

/// A prompt image, a sub-agent whose nested call returns an image, and a
/// screenshot tool returning two.
async fn images_and_a_subagent(mgr: &ChatManager, sink: &dyn SessionSink) {
    mgr.send_message("c1", "what is in this one?", Some(&["att".into()]), None)
        .await
        .unwrap();
    sink.on_message(
        blocks(json!([
            { "type": "text", "text": "Asking a helper." },
            { "type": "tool_use", "id": "toolu_task", "name": "Task", "input": { "prompt": "look" } },
        ])),
        None,
    );
    sink.on_subagent_child(
        "toolu_task",
        blocks(
            json!([{ "type": "tool_use", "id": "toolu_read", "name": "Read",
            "input": { "file_path": "/tmp/shot.png" }, "parentToolUseId": "toolu_task" }]),
        ),
    );
    sink.on_subagent_child(
        "toolu_task",
        blocks(
            json!([{ "type": "tool_result", "toolUseId": "toolu_read", "content": "",
            "isError": false, "images": [image(5)], "parentToolUseId": "toolu_task" }]),
        ),
    );
    sink.on_tool_result(
        blocks(json!([{ "type": "tool_result", "toolUseId": "toolu_task",
            "content": "the helper is done", "isError": false }])),
        None,
    );
    screenshot(sink);
    task_item(
        sink,
        "update",
        "TaskUpdate",
        json!({"taskId": "1", "status": "completed"}),
        "Updated task #1 status",
    );
    sink.on_message(
        blocks(json!([{ "type": "text", "text": "Both frames match." }])),
        None,
    );
    sink.on_result(ok_result());
}

fn screenshot(sink: &dyn SessionSink) {
    sink.on_message(
        blocks(json!([{ "type": "tool_use", "id": "toolu_shot", "name": "mcp__browser__screenshot", "input": {} }])),
        None,
    );
    sink.on_tool_result(
        blocks(
            json!([{ "type": "tool_result", "toolUseId": "toolu_shot", "content": "2 frames",
            "isError": false, "images": [image(7), image(11)] }]),
        ),
        None,
    );
}

fn wire(display: &[DisplayMessage]) -> (Value, Value) {
    (
        serde_json::to_value(display).unwrap(),
        serde_json::to_value(mainframe_acp::encode(display)).unwrap(),
    )
}

/// The fixture really carries what the release must preserve.
fn assert_covers_every_feature(display: &[DisplayMessage]) {
    let text = serde_json::to_string(display).unwrap();
    for (what, needle) in [
        ("a prompt image", payload(3, 4_096)),
        ("a nested tool-result image", payload(5, 4_096)),
        ("a tool-result image", payload(11, 4_096)),
        ("a nested tool call", "toolu_read".into()),
        ("completed tool timing", "completedAt".into()),
        ("a turn duration", "turnDurationMs".into()),
        ("the provider-switch divider", "segdiv-s1".into()),
    ] {
        assert!(text.contains(&needle), "the fixture lacks {what}");
    }
}

fn age(mgr: &ChatManager) {
    mgr.set_last_used_at_for_test("c1", now_ms() - 60 * MINUTE);
}

#[tokio::test]
async fn the_rebuilt_display_and_its_encoding_match_the_incremental_ones() {
    let (mgr, _surface) = live_chat().await;
    let incremental = mgr.get_resume_snapshot("c1").await.messages;
    assert_covers_every_feature(&incremental);
    age(&mgr);

    scan(&mgr).await;
    assert!(!projected(&mgr));
    let rebuilt = mgr.get_resume_snapshot("c1").await.messages;

    assert_eq!(update_subject(&incremental), Some("Check screenshots"));
    assert_eq!(update_subject(&rebuilt), update_subject(&incremental));
    assert_eq!(rebuilt, incremental);
    assert_eq!(wire(&rebuilt), wire(&incremental));
}

/// The adapter appends while the chat is released: the live emission rebuilds
/// the projection in full, and the result equals the incremental projector
/// appending onto the display the chat had before the release.
#[tokio::test]
async fn an_append_while_released_matches_an_incremental_append() {
    let (mgr, surface) = live_chat().await;
    age(&mgr);
    scan(&mgr).await;
    assert!(!projected(&mgr));
    let raw = || {
        mgr.shared
            .messages
            .lock()
            .unwrap()
            .get("c1")
            .unwrap()
            .clone()
    };
    let before = raw();

    let sink = active_sink(&mgr);
    sink.on_message(
        blocks(json!([{ "type": "text", "text": "One more thing." }])),
        None,
    );

    let after = raw();
    let mut reference = IncrementalProjector::new();
    let categories = mgr.shared.deps.get_tool_categories("c1");
    let project = |projector: &mut IncrementalProjector, raw: &[ChatMessage], changes| {
        projector
            .project(ProjectionInput {
                raw,
                overlay: None,
                categories: categories.as_ref(),
                changes,
            })
            .snapshot
            .materialize()
    };
    project(&mut reference, &before, Default::default());
    let expected = project(
        &mut reference,
        &after,
        [RawChange::Appended].into_iter().collect(),
    );

    let live = surface.last_display().expect("the append was emitted");
    assert!(live.0, "the first emission after a release is a full delta");
    assert_eq!(live.1, expected);
    assert_eq!(wire(&live.1), wire(&expected));
    assert_eq!(mgr.get_resume_snapshot("c1").await.messages, expected);
}
