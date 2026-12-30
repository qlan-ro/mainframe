//! A background task's notification that comes while a turn runs: the turn
//! goes on through its result (no turn opens at the notification, so nothing
//! draws an opener there), the end lands under the call that launched the
//! work, and the notification wakes the turn after. Live and history agree.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::claude_runs;
use crate::parity_support as support;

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

/// `entry` as the CLI streams it. A notification that wakes an idle agent has no `user` line.
fn streamed(entry: &Value) -> Vec<Value> {
    let Some(body) = entry["message"]["content"].as_str() else {
        return vec![entry.clone()];
    };
    let field = |tag: &str| {
        let (_, rest) = body.split_once(&format!("<{tag}>")).unwrap();
        rest.split_once(&format!("</{tag}>")).unwrap().0
    };
    // The CLI gives the event a uuid of its own; it only has to tell one wake from another.
    let ended = json!({"type": "system", "subtype": "task_notification", "sessionId": SESSION,
        "uuid": entry["uuid"], "task_id": entry["uuid"], "tool_use_id": field("tool-use-id"),
        "status": "completed", "summary": field("summary")});
    vec![
        ended,
        json!({"type": "system", "subtype": "init", "sessionId": SESSION}),
    ]
}

#[tokio::test]
async fn each_notification_that_wakes_an_idle_agent_opens_a_turn_live_as_after_a_reload() {
    let notified = |id: &str| {
        json!(format!(
            "<task-notification><task-id>{id}</task-id><tool-use-id>toolu_bg</tool-use-id><status>completed</status><summary>{id} passed</summary></task-notification>"
        ))
    };
    let call = |id: &str| json!([{"type": "tool_use", "id": id, "name": "Bash", "input": {"command": "ls"}}]);
    let done = |id: &str| json!([{"type": "tool_result", "tool_use_id": id, "content": "ok"}]);
    let (assistant, user) = ("assistant", "user");
    let mut parent = None;
    let entries: Vec<Value> = [
        ("u1", user, text("Run the checks."), None),
        ("a1", assistant, text("Started."), Some("end_turn")),
        ("tests", user, notified("tests"), None),
        ("b1", assistant, call("toolu_1"), Some("tool_use")),
        ("b2", user, done("toolu_1"), None),
        ("b3", assistant, text("All green."), Some("end_turn")),
        ("build", user, notified("build"), None),
        ("c1", assistant, call("toolu_2"), Some("tool_use")),
        ("c2", user, done("toolu_2"), None),
        ("c3", assistant, text("Cleaning up."), Some("tool_use")),
        ("c4", assistant, call("toolu_3"), Some("tool_use")),
    ]
    .into_iter()
    .map(|(id, kind, content, stop)| entry(id, parent.replace(id), kind, content, stop))
    .collect();
    let transcript: String = entries.iter().map(|entry| format!("{entry}\n")).collect();
    let live = claude_runs::run_live(&entries.iter().flat_map(streamed).collect::<Vec<_>>());
    let history = claude_runs::run_history(SESSION, &transcript, &[]).await;
    let turns_of = |display| {
        without_presented_facts(without_live_presentation(stream_turns(
            display,
            Level::Full,
        )))
    };
    let (live, history) = (turns_of(&live), turns_of(&history));
    assert_eq!(live.len(), 3, "the prompt's turn and one per notification");
    assert_turns_eq(&live, &history, "turns woken by notifications");
}

/// The turns `live` streams, once they are the ones `disk` reloads.
async fn same_turns(live: &[Value], disk: &[Value], what: &str) -> Vec<Vec<EncodedItem>> {
    let transcript: String = disk.iter().map(|entry| format!("{entry}\n")).collect();
    let live = claude_runs::run_live(live);
    let history = claude_runs::run_history(SESSION, &transcript, &[]).await;
    let turns_of = |display| {
        without_presented_facts(without_live_presentation(stream_turns(
            display,
            Level::Full,
        )))
    };
    let (live, history) = (turns_of(&live), turns_of(&history));
    assert_turns_eq(&live, &history, what);
    live
}

#[tokio::test]
async fn a_notification_the_running_turn_took_in_ends_its_task_live_as_after_a_reload() {
    let [prompt, launch, launched, notified, reply, _] = entries().try_into().unwrap();
    // The CLI stores the one it took in as an attachment, and streams it as an echo.
    let mut stored = json!({"type": "attachment", "attachment": {"type": "queued_command",
        "commandMode": "task-notification", "prompt": notified["message"]["content"]}});
    for key in ["uuid", "parentUuid", "sessionId", "timestamp"] {
        stored[key] = notified[key].clone();
    }
    let mut echo = notified.clone();
    echo["isReplay"] = json!(true);
    let ended = streamed(&notified).remove(0);
    let before = [prompt, launch, launched];
    let live = [&before[..], &[ended, echo, reply.clone()]].concat();
    let disk = [&before[..], &[stored, reply]].concat();
    let turns = same_turns(&live, &disk, "a notification taken in").await;
    assert_eq!(turns.len(), 1);
    assert_eq!(
        turn_meta(turns[0].last().unwrap())["completes"][0]["call"],
        "toolu_bg"
    );
}

#[tokio::test]
async fn one_reply_to_two_notifications_ends_both_tasks_live_as_after_a_reload() {
    let notified = |id: &str| {
        json!(format!(
            "<task-notification><task-id>{id}</task-id><tool-use-id>call-{id}</tool-use-id><status>completed</status><summary>{id} passed</summary></task-notification>"
        ))
    };
    let end = Some("end_turn");
    let disk = [
        entry("u1", None, "user", text("Run the checks."), None),
        entry("a1", Some("u1"), "assistant", text("Started."), end),
        entry("tests", Some("a1"), "user", notified("tests"), None),
        entry("build", Some("tests"), "user", notified("build"), None),
        entry("b1", Some("build"), "assistant", text("All green."), end),
    ];
    // The first turn says nothing; only its result says that it ran.
    let silent =
        json!({"type": "result", "subtype": "success", "is_error": false, "sessionId": SESSION});
    let mut live: Vec<Value> = disk.iter().flat_map(streamed).collect();
    let second = live.iter().position(|event| event["uuid"] == "build");
    live.insert(second.unwrap(), silent);
    let turns = same_turns(&live, &disk, "one reply to two notifications").await;
    assert_eq!(turns.len(), 2);
    let completes = turn_meta(&turns[1][0])["completes"].clone();
    let calls: Vec<&Value> = completes
        .as_array()
        .unwrap()
        .iter()
        .map(|end| &end["call"])
        .collect();
    assert_eq!(calls, ["call-tests", "call-build"]);
}
