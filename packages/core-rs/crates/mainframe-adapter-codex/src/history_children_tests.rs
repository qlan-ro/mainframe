use super::*;
use crate::jsonrpc::JsonRpcHandlers;
use serde_json::json;

/// A stand-in app-server that answers with an empty turn page.
fn empty_thread_server() -> Arc<JsonRpcClient> {
    let child = tokio::process::Command::new("/bin/sh")
        .args([
            "-c",
            r#"while IFS= read -r line; do
  id=$(printf '%s' "$line" | sed -n 's/.*"id":\([0-9][0-9]*\).*/\1/p')
  printf '{"jsonrpc":"2.0","id":%s,"result":{"data":[],"nextCursor":null}}\n' "$id"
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
async fn only_a_compressed_rollout_of_the_child_itself_keeps_its_history_cacheable() {
    let dir = tempfile::tempdir().unwrap();
    let [rollout, missing, other] = ["2026-11-26-child-1", "child-1", "other-thread"]
        .map(|name| dir.path().join(format!("rollout-{name}.jsonl.zst")));
    std::fs::write(&rollout, [0x28, 0xb5, 0x2f, 0xfd, 1, 2, 3]).unwrap();
    std::fs::write(&other, [1, 2, 3]).unwrap();
    let server = empty_thread_server();
    for (path, stamped) in [(&missing, false), (&other, false), (&rollout, true)] {
        let (children, dependencies) = load_children(
            &server,
            "test-codex",
            &["child-1".into()],
            &metadata(path),
            None,
            &mut HistoryImages::new(None),
        )
        .await;
        assert_eq!(children.items["child-1"].len(), 0, "{path:?}");
        assert_eq!(dependencies.is_some(), stamped, "{path:?}");
        let [stamp] = &dependencies.unwrap_or_default()[..] else {
            continue;
        };
        assert_eq!((&stamp.path, stamp.len), (path, 7));
        assert!(stamp.is_current().await);
        std::fs::write(path, [0x28, 0xb5, 0x2f, 0xfd, 9]).unwrap();
        assert!(!stamp.is_current().await, "a rewrite invalidates the stamp");
    }
    server.close();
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

/// Two children whose steps share an id, or a legacy rollout's fallback
/// position, each keep their own step, turn and card on reload, as the live
/// path stamps them (#467).
#[test]
fn each_childs_step_keeps_its_own_turn_and_card() {
    use mainframe_types::transcript_presentation::{
        PRESENTATION_CONTEXT_KEY, TranscriptPresentation,
    };
    let thread_read = |turn: &str, text: &str, _: &str| {
        let step = json!({"id":"same","type":"agentMessage","text":text,"phase":"final_answer"});
        let turns = json!([{"id":turn,"status":"completed","items":[step]}]);
        let turns: Vec<ThreadReadTurn> = serde_json::from_value(turns).unwrap();
        (turns[0].items.clone(), turns)
    };
    let legacy_rollout = |turn: &str, text: &str, child: &str| {
        rollout::child_turns(&legacy_child_rollout(turn, text), child)
    };
    let started = |card: &str, child: &str| json!({"type":"subAgentActivity","id":card,"kind":"started","agentThreadId":child,"agentPath":"/root/x"});
    let parent = json!([{"id":"turn","status":"completed","items":[started("card-a", "child-a"), started("card-b", "child-b")]}]);
    let parent: Vec<ThreadReadTurn> = serde_json::from_value(parent).unwrap();
    let cases = [
        ("child-a", "turn-a", "card-a", "a done"),
        ("child-b", "turn-b", "card-b", "b done"),
    ];
    type Source<'a> = &'a dyn Fn(&str, &str, &str) -> (Vec<ThreadItem>, Vec<ThreadReadTurn>);
    for (source, read, ids) in [
        ("thread/read", &thread_read as Source, ["same", "same"]),
        ("legacy rollout", &legacy_rollout, ["child-a", "child-b"]),
    ] {
        let mut children = Children::default();
        for (child, turn, _, text) in cases {
            let (items, turns) = read(turn, text, child);
            children.items.insert(child.into(), items);
            children.turns.insert(child.into(), turns);
        }
        let messages = crate::presentation_history::convert_turns(
            &parent,
            "thread",
            &children,
            &HashMap::new(),
        );
        for ((child, turn, card, text), id) in cases.into_iter().zip(ids) {
            let case = format!("{source} {child}");
            let step = messages
                .iter()
                .find(|m| m.content.iter().any(|b| json!(b)["text"] == text))
                .expect("the child's step");
            assert!(step.id.starts_with(id), "{case}: {}", step.id);
            assert_eq!(json!(step.content)[0]["parentToolUseId"], card, "{case}");
            let context = step.metadata.as_ref().unwrap()[PRESENTATION_CONTEXT_KEY].clone();
            let context: TranscriptPresentation = serde_json::from_value(context).unwrap();
            assert_eq!(context.turn_id, json!([child, turn]).to_string(), "{case}");
            assert_eq!(context.parent_tool_use_id.as_deref(), Some(card), "{case}");
        }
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

#[test]
fn a_childs_file_edits_show_their_changes() {
    let patch = "*** Begin Patch\n*** Update File: src/a.rs\n*** Move to: src/b.rs\n@@ fn one() {\n-old\n+new\n\n@@\n keep\n+added\n*** End of File\n*** End Patch\n";
    let diff = "@@ -40,2 +40,2 @@\n-old\n+new\n \n@@ -90 +90,2 @@\n keep\n+added";
    let changes = json!({"src/a.rs":{"type":"update","unified_diff":diff,"move_path":"src/b.rs"}});
    let legacy = json!({"type":"patch_apply_end","call_id":"call-1","changes":changes});
    let paged = json!({"type":"item_completed","item":{"type":"FileChange","id":"call-1","changes":changes}});
    for (name, event, starts) in [
        ("call only", json!({"type":"token_count"}), [1, 3]),
        ("legacy event", legacy, [40, 90]),
        ("completed item", paged, [40, 90]),
    ] {
        let raw = [
            json!({"type":"response_item","payload":{"type":"custom_tool_call","name":"apply_patch","call_id":"call-1","input":patch}}),
            json!({"type":"event_msg","payload":event}),
            json!({"type":"response_item","payload":{"type":"custom_tool_call_output","call_id":"call-1","output":"Exit code: 0"}}),
        ]
        .map(|line| line.to_string())
        .join("\n");
        let (items, _) = rollout::child_turns(&raw, "child");
        let [ThreadItem::FileChange(item)] = &items[..] else {
            panic!("{name}: {items:?}");
        };
        assert_eq!(
            json!(item.changes[0].kind),
            json!({"type":"update","move_path":"src/b.rs"}),
            "{name}"
        );
        let hunks = crate::history::file_change_patch(&item.changes[0]).unwrap();
        assert_eq!(hunks[0].lines, ["-old", "+new", " "], "{name}");
        assert_eq!(hunks[1].lines, [" keep", "+added"], "{name}");
        assert_eq!([0, 1].map(|at| hunks[at].old_start), starts, "{name}");
        assert_eq!((hunks[1].old_lines, hunks[1].new_lines), (1, 2), "{name}");
    }
}
