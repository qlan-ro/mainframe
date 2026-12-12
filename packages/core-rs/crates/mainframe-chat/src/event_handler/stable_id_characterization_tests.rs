//! Checks live message ids. Without a vendor id, each call mints a fresh
//! nanoid. With a vendor id, `MessageMetadata` and `on_tool_result` retain it
//! as `ChatMessage.id`, including for compaction markers.

use super::tests::Harness;
use super::*;
use crate::test_support::test_chat;

/// A sink over a fresh "chat-shape" whose cache clock is pinned to 1000.
pub(super) fn shape_harness() -> Harness {
    let messages = Arc::new(Mutex::new(MessageCache::with_clock(Arc::new(|| 1000))));
    Harness::with_queue(
        Arc::new(Mutex::new(ActiveChat::new(test_chat("chat-shape"), None))),
        Vec::new(),
        messages,
    )
}

fn sink() -> (Arc<dyn SessionSink>, Arc<Mutex<MessageCache>>) {
    let h = shape_harness();
    (h.sink("chat-shape"), h.messages())
}

fn bash_tool_use() -> MessageContent {
    let mut input = HashMap::new();
    input.insert(
        "command".to_string(),
        serde_json::Value::String("ls -la".to_string()),
    );
    MessageContent::Node(MessageContentNode::ToolUse {
        timing: None,
        command_execution: None,
        id: "tu-1".to_string(),
        name: "Bash".to_string(),
        input,
        parent_tool_use_id: None,
    })
}

fn bash_tool_result() -> MessageContent {
    MessageContent::Node(MessageContentNode::ToolResult {
        denied: false,
        interrupted: false,
        tool_use_id: "tu-1".to_string(),
        content: "done".to_string(),
        is_error: false,
        structured_patch: None,
        original_file: None,
        modified_file: None,
        images: Vec::new(),
        parent_tool_use_id: None,
    })
}

fn assistant_metadata() -> mainframe_types::adapter::MessageMetadata {
    mainframe_types::adapter::MessageMetadata {
        out_of_turn: false,
        hidden_prompt_event: None,
        ended_tasks: Vec::new(),
        turn_group: None,
        model: Some("claude-3-5-sonnet".to_string()),
        usage: None,
        vendor_id: None,
    }
}

fn cached_messages(messages: &Arc<Mutex<MessageCache>>) -> Vec<ChatMessage> {
    messages
        .lock_recover()
        .get("chat-shape")
        .cloned()
        .unwrap_or_default()
}

fn message_ids(messages: &Arc<Mutex<MessageCache>>) -> Vec<String> {
    cached_messages(messages)
        .iter()
        .map(|m| m.id.clone())
        .collect()
}

/// Without a vendor id, `create_transient_message` mints a fresh nanoid on
/// every call, even when the content is identical.
#[test]
fn live_path_mints_a_fresh_id_per_call_regardless_of_identical_content() {
    let (sink, messages) = sink();

    sink.on_message(vec![bash_tool_use()], Some(assistant_metadata()));
    sink.on_message(vec![bash_tool_use()], Some(assistant_metadata()));

    let ids = message_ids(&messages);
    assert_eq!(ids.len(), 2);
    assert_ne!(
        ids[0], ids[1],
        "nanoid must mint a fresh id on every call today (no vendor id exists yet)"
    );
}

/// A vendor id threaded through `MessageMetadata`/`on_tool_result`
/// becomes the `ChatMessage.id` verbatim.
#[test]
fn a_shared_vendor_id_produces_the_same_message_id_on_message_and_on_tool_result() {
    let (sink, messages) = sink();
    let mut metadata = assistant_metadata();
    metadata.vendor_id = Some("entry-uuid-1".to_string());

    sink.on_message(vec![bash_tool_use()], Some(metadata));
    sink.on_tool_result(vec![bash_tool_result()], Some("entry-uuid-1".to_string()));

    let ids = message_ids(&messages);
    assert_eq!(
        ids,
        vec!["entry-uuid-1".to_string(), "entry-uuid-1".to_string()]
    );
}

/// The compaction pill's live id must match what history
/// reconstruction would assign it — the transcript entry's own vendor id,
/// not a minted nanoid, so live and reload agree.
#[test]
fn compaction_pill_id_matches_history() {
    let (sink, messages) = sink();

    sink.on_compact(Some("entry-uuid-9"));

    let ids = message_ids(&messages);
    assert_eq!(ids, vec!["entry-uuid-9".to_string()]);
}
