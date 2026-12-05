//! A background task's notification that comes while a turn runs: the turn
//! goes on through its result (no turn opens at the notification, so nothing
//! draws an opener there), the end lands under the call that launched the
//! work, and the notification wakes the turn after. Live and history agree.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

#[path = "turn_parity/claude_runs.rs"]
#[expect(dead_code, reason = "Shared with the other parity tests")]
mod claude_runs;
#[path = "turn_parity/support.rs"]
mod support;

use mainframe_acp::EncodedItem;
use serde_json::{Value, json};
use support::{
    Level, assert_turns_eq, stream_turns, without_live_presentation, without_presented_facts,
};

const SESSION: &str = "wake-parity";

fn entry(id: &str, parent: Option<&str>, kind: &str, content: Value, stop: Option<&str>) -> Value {
    json!({
        "type": kind, "uuid": id, "parentUuid": parent, "sessionId": SESSION,
        "timestamp": "2026-01-01T00:00:00.000Z", "promptId": id,
        "message": {"id": id, "role": kind, "content": content, "stop_reason": stop},
    })
}

fn text(value: &str) -> Value {
    json!([{"type": "text", "text": value}])
}

fn entries() -> Vec<Value> {
    let launch = json!([{"type": "tool_use", "id": "toolu_bg", "name": "Bash", "input": {
        "command": "npm run dev", "description": "Start the dev server", "run_in_background": true}}]);
    let launched = json!([{"type": "tool_result", "tool_use_id": "toolu_bg",
        "content": "Command running in background with ID: task-2. Output is being written to: /tmp/task-2.output"}]);
    let notified = "<task-notification><task-id>task-2</task-id><tool-use-id>toolu_bg</tool-use-id><status>completed</status><summary>Server ready</summary></task-notification>";
    vec![
        entry("u1", None, "user", text("Start the server."), None),
        entry("a1", Some("u1"), "assistant", launch, Some("tool_use")),
        entry("r1", Some("a1"), "user", launched, None),
        entry("n1", Some("r1"), "user", json!(notified), None),
        entry(
            "a2",
            Some("n1"),
            "assistant",
            text("It is starting."),
            Some("end_turn"),
        ),
        entry(
            "f1",
            Some("a2"),
            "assistant",
            text("The server is up."),
            Some("end_turn"),
        ),
    ]
}

fn turn_meta(item: &EncodedItem) -> Value {
    let item = serde_json::to_value(item).unwrap();
    let meta = item
        .as_object()
        .and_then(|item| item.values().next())
        .and_then(|body| body.pointer("/meta/_mainframe.dev/turn"));
    meta.cloned().unwrap_or(Value::Null)
}

#[tokio::test]
async fn a_notification_inside_a_running_turn_keeps_the_turn_and_lands_under_its_launch() {
    let entries = entries();
    let transcript: String = entries.iter().map(|entry| format!("{entry}\n")).collect();
    let live = claude_runs::run_live(&entries);
    let history = claude_runs::run_history(SESSION, &transcript, &[]).await;
    let turns_of = |display| {
        without_presented_facts(without_live_presentation(stream_turns(
            display,
            Level::Full,
        )))
    };
    let (live, history) = (turns_of(&live), turns_of(&history));
    assert_turns_eq(&live, &history, "a notification inside a running turn");
    for (side, turns) in [("live", &live), ("history", &history)] {
        // The prompt's turn, through its result, and the turn the notification woke.
        assert_eq!(turns.len(), 2, "{side}");
        let active = &turns[0];
        let ids: Vec<&str> = active.iter().map(EncodedItem::id).collect();
        assert!(
            ids.iter().any(|id| id.contains("toolu_bg")),
            "{side}: {ids:?}"
        );
        let said = serde_json::to_string(active).unwrap();
        assert!(
            said.contains("It is starting."),
            "{side}: the reply after it left its turn"
        );
        let turn_ids: Vec<Value> = active
            .iter()
            .map(|item| turn_meta(item)["id"].clone())
            .collect();
        assert!(
            turn_ids.windows(2).all(|pair| pair[0] == pair[1]),
            "{side}: {turn_ids:?}"
        );
        // The end names the call that launched the work, inside the turn it ran in.
        let ended = json!([{"call": "toolu_bg", "status": "completed", "kind": "command",
            "label": "Start the dev server"}]);
        assert!(
            active
                .iter()
                .any(|item| turn_meta(item)["completes"] == ended),
            "{side}: no completion in the active turn"
        );
        // The turn the notification woke opens with what ended.
        assert_eq!(turn_meta(&turns[1][0])["completes"], ended, "{side}");
    }
}
