use super::*;
use crate::jsonrpc::JsonRpcHandlers;

/// A stand-in app-server that answers every request with an empty thread, the
/// way the CLI answers `thread/read` for a child it read from a rollout.
fn empty_thread_server() -> Arc<JsonRpcClient> {
    let child = tokio::process::Command::new("/bin/sh")
        .args([
            "-c",
            r#"while IFS= read -r line; do
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9][0-9]*\).*/\1/p')
  printf '{"jsonrpc":"2.0","id":%s,"result":{"thread":{"id":"child","turns":[]}}}\n' "$id"
done"#,
        ])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .unwrap();
    Arc::new(JsonRpcClient::new(
        child,
        JsonRpcHandlers {
            on_activity: Box::new(|| {}),
            on_notification: Box::new(|_, _| {}),
            on_request: Box::new(|_, _, _| {}),
            on_error: Box::new(|_| {}),
            on_exit: Box::new(|_| {}),
        },
    ))
}

fn metadata(path: &std::path::Path) -> HashMap<String, AgentMetadata> {
    HashMap::from([(
        "child-1".to_string(),
        AgentMetadata {
            nickname: None,
            role: None,
            rollout_path: Some(path.to_string_lossy().into_owned()),
        },
    )])
}

#[tokio::test]
async fn a_compressed_child_rollout_is_stamped_so_the_history_stays_cacheable() {
    let dir = tempfile::tempdir().unwrap();
    let rollout = dir.path().join("rollout-2026-11-26-child-1.jsonl.zst");
    tokio::fs::write(&rollout, [0x28, 0xb5, 0x2f, 0xfd, 1, 2, 3])
        .await
        .unwrap();
    let server = empty_thread_server();

    let (items, dependencies) =
        load_children(&server, &["child-1".into()], &metadata(&rollout), None)
            .await
            .unwrap();
    server.close();

    assert_eq!(items.items.get("child-1").map(Vec::len), Some(0));
    let dependencies = dependencies.expect("a stamped child keeps the snapshot writable");
    assert_eq!(dependencies.len(), 1);
    assert_eq!(dependencies[0].path, rollout);
    assert_eq!(dependencies[0].len, 7);
    assert!(dependencies[0].is_current().await);
    tokio::fs::write(&rollout, [0x28, 0xb5, 0x2f, 0xfd, 9])
        .await
        .unwrap();
    assert!(
        !dependencies[0].is_current().await,
        "a rewritten compressed rollout must invalidate the stamp"
    );
}

#[tokio::test]
async fn a_child_without_a_rollout_file_still_disables_the_snapshot() {
    let dir = tempfile::tempdir().unwrap();
    let missing = dir.path().join("rollout-child-1.jsonl.zst");
    let server = empty_thread_server();

    let (_, dependencies) = load_children(&server, &["child-1".into()], &metadata(&missing), None)
        .await
        .unwrap();
    server.close();

    assert!(dependencies.is_none());
}

#[tokio::test]
async fn a_rollout_path_naming_another_thread_is_not_trusted_as_a_stamp() {
    let dir = tempfile::tempdir().unwrap();
    let other = dir.path().join("rollout-other-thread.jsonl.zst");
    tokio::fs::write(&other, [1, 2, 3]).await.unwrap();
    let server = empty_thread_server();

    let (_, dependencies) = load_children(&server, &["child-1".into()], &metadata(&other), None)
        .await
        .unwrap();
    server.close();

    assert!(dependencies.is_none());
}

/// A child rollout from before `item_completed` events: one turn whose agent
/// message keeps the reader's fallback id.
fn legacy_child_rollout(turn: &str, text: &str) -> String {
    [
        json!({"type":"event_msg","payload":{"type":"task_started","turn_id":turn}}),
        json!({"type":"response_item","payload":{"type":"message","role":"assistant",
            "content":[{"type":"output_text","text":text}]}}),
        json!({"type":"event_msg","payload":{"type":"task_complete","turn_id":turn}}),
    ]
    .map(|line| line.to_string())
    .join("\n")
}

/// Two legacy children whose steps sit at the same fallback position each keep
/// their own step, turn and card on reload (#467).
#[test]
fn legacy_children_at_the_same_fallback_position_keep_their_own_turn_and_card() {
    use mainframe_types::transcript_presentation::{
        PRESENTATION_CONTEXT_KEY, TranscriptPresentation,
    };
    let mut children = Children::default();
    for (child, turn, text) in [
        ("child-a", "turn-a", "a done"),
        ("child-b", "turn-b", "b done"),
    ] {
        let (items, turns) = rollout::child_turns(&legacy_child_rollout(turn, text), child);
        children.items.insert(child.into(), items);
        children.turns.insert(child.into(), turns);
    }
    let parent: Vec<ThreadReadTurn> = serde_json::from_value(json!([{"id":"turn","status":"completed","items":[
        {"type":"subAgentActivity","id":"card-a","kind":"started","agentThreadId":"child-a","agentPath":"/root/a"},
        {"type":"subAgentActivity","id":"card-b","kind":"started","agentThreadId":"child-b","agentPath":"/root/b"}
    ]}]))
    .unwrap();
    let messages =
        crate::presentation_history::convert_turns(&parent, "thread", &children, &HashMap::new());

    for (child, turn, card, text) in [
        ("child-a", "turn-a", "card-a", "a done"),
        ("child-b", "turn-b", "card-b", "b done"),
    ] {
        let step = messages
            .iter()
            .find(|m| m.content.iter().any(|b| json!(b)["text"] == text))
            .expect("the child's step");
        assert!(
            step.id.starts_with(child),
            "fallback id {} names its child",
            step.id
        );
        let p: TranscriptPresentation = serde_json::from_value(
            step.metadata.as_ref().expect("stamped")[PRESENTATION_CONTEXT_KEY].clone(),
        )
        .unwrap();
        assert_eq!(p.turn_id, json!([child, turn]).to_string());
        assert_eq!(p.parent_tool_use_id.as_deref(), Some(card));
    }
}

#[test]
fn child_rollout_keeps_recorded_user_input_without_exposing_injected_context() {
    let raw = concat!(
        r#"{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"Injected context"}]}}"#,
        "\n",
        r#"{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"UserMessage","id":"input","content":[{"type":"text","text":"Read the diff."}]}}}"#,
        "\n",
    );
    let (items, _) = super::rollout::child_turns(raw, "child");
    assert_eq!(items.len(), 1);
    let ThreadItem::UserMessage(input) = &items[0] else {
        panic!("expected recorded child input");
    };
    assert_eq!(
        crate::history_convert::user_message_text(input),
        "Read the diff."
    );
}
