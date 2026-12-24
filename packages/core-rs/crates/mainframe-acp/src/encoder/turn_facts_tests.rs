//! What a step's stamp says besides its place: its outcome, the work it starts
//! or ends, and what shows a container.

use mainframe_types::acp::tool_call::ToolCallStatus;
use serde_json::{Value, json};

use super::super::test_support::*;
use crate::encoder::{EncodedItem, encode_containers};

#[test]
fn a_failed_step_is_retried_once_a_later_same_call_succeeds() {
    let moved = format!(
        "Command did not complete within {} and was moved to the background",
        "x".repeat(250)
    );
    for (case, name, failed, (then, result), outcome) in [
        (
            "a label is no part of a command",
            "Bash",
            json!({"command": "make", "description": "run"}),
            (json!({"command": "make", "description": "again"}), "ok"),
            "retried",
        ),
        (
            "started in the background, it proves nothing",
            "Bash",
            json!({"command": "make"}),
            (
                json!({"command": "make", "run_in_background": true}),
                "started",
            ),
            "failed",
        ),
        (
            "nor does one the CLI moved there, however late it says so",
            "Bash",
            json!({"command": "make"}),
            (json!({"command": "make"}), moved.as_str()),
            "failed",
        ),
        (
            "another command",
            "Bash",
            json!({"command": "make"}),
            (json!({"command": "ls"}), "ok"),
            "failed",
        ),
        // Arguments compare as the desktop's `JSON.stringify(canonical(…))` did.
        (
            "false is not null",
            "Edit",
            json!({"flag": false}),
            (json!({"flag": null}), "ok"),
            "failed",
        ),
        (
            "0 is not false",
            "Edit",
            json!({"n": 0}),
            (json!({"n": false}), "ok"),
            "failed",
        ),
        (
            "a number is one value however it is written",
            "Edit",
            json!({"n": 1, "k": [2.0]}),
            (json!({"k": [2], "n": 1.0}), "ok"),
            "retried",
        ),
        (
            "an empty object is an empty array",
            "Edit",
            json!({"f": {}}),
            (json!({"f": []}), "ok"),
            "retried",
        ),
        (
            "an object is its pairs in key order",
            "Edit",
            json!({"a": {"y": 1, "x": 2}}),
            (json!({"a": [["x", 2], ["y", 1]]}), "ok"),
            "retried",
        ),
        (
            "and only in key order",
            "Edit",
            json!({"a": {"y": 1, "x": 2}}),
            (json!({"a": [["y", 1], ["x", 2]]}), "ok"),
            "failed",
        ),
        (
            "keys sort by UTF-16 unit: U+FF5E after U+1F600's surrogates",
            "Edit",
            json!({"a": {"\u{ff5e}": 1, "\u{1f600}": 2}}),
            (json!({"a": [["\u{1f600}", 2], ["\u{ff5e}", 1]]}), "ok"),
            "retried",
        ),
    ] {
        let calls = json!([
            call("t1", name, failed, Some(("boom", true))),
            call("t2", name, then, Some((result, false))),
        ]);
        let got = lines(&[user("u1"), reply("a1", calls)]);
        let expected = [
            format!("tool:t1 turn:u1/0 work outcome={outcome}"),
            "tool:t2 turn:u1/0 work".to_string(),
        ];
        assert_eq!(got[1..], expected, "{case}");
    }
}

/// #563: a refused call fails to ACP and is no failure of the turn; nor is a
/// command the user stopped.
#[test]
fn a_refused_or_interrupted_call_is_not_a_failed_step() {
    let mut refused = bash("t1", "rm -rf build", true);
    refused["result"]["denied"] = json!(true);
    let mut stopped = bash("t2", "sleep 60", true);
    stopped["result"]["interrupted"] = json!(true);
    let mut cancelled = source(&[1], "codex", "p1");
    cancelled["presentation"]["state"] = json!("cancelled");
    let messages = [
        user("u1"),
        message(
            "a1",
            "assistant",
            json!([refused, stopped]),
            sourced(&[cancelled]),
        ),
    ];
    assert_eq!(
        lines(&messages),
        [
            "message:0:top:u1 turn:u1/0 prompt facts={end:stopped}",
            "tool:t1 turn:u1/0 work",
            "tool:t2 turn:u1/0 work",
        ]
    );
    let statuses: Vec<ToolCallStatus> = encode_containers(&messages, None)[1]
        .iter()
        .filter_map(|item| match item {
            EncodedItem::ToolCall { status, .. } => Some(*status),
            _ => None,
        })
        .collect();
    assert_eq!(
        statuses,
        [ToolCallStatus::Failed, ToolCallStatus::Cancelled]
    );
}

#[test]
fn a_call_that_starts_lasting_work_names_its_kind_and_shows_what_it_loads() {
    let skill = |id, name| {
        call(
            id,
            "Skill",
            json!({ "skill": name }),
            Some(("Launching", false)),
        )
    };
    let loaded = |id| {
        let skill =
            json!({"type": "skill_loaded", "skillName": "review", "path": "p", "content": "c"});
        message(id, "system", json!([skill]), Value::Null)
    };
    let delivered = |id, content| message(id, "user", content, Value::Null);
    let messages = [
        user("u1"),
        reply(
            "a1",
            json!([
                skill("s1", " \tplugin:review\n"),
                skill("s2", "review"),
                delegate("d1", "T1"),
                call("w1", "Workflow", json!({"name": "w"}), None),
            ]),
        ),
        loaded("l1"),
        loaded("l2"),
        delivered("r1", json!([task_result("T1", "running")])),
        delivered("r2", json!([task_result("other", "running")])),
    ];
    assert_eq!(
        lines(&messages)[1..],
        [
            "tool:s1 turn:u1/0 marker",
            "tool:s2 turn:u1/0 marker",
            "tool:d1 turn:u1/0 work child=task",
            "tool:w1 turn:u1/0 work child=workflow",
            // Each load is shown by the newest call for it still unclaimed.
            "message:0:top:l1 turn:u1/0 marker absorbedBy=[s2]",
            "message:0:top:l2 turn:u1/0 marker absorbedBy=[s1]",
            "message:0:top:r1 turn:r1/0 prompt absorbedBy=[d1]",
            // No card names that task: the result keeps a line of its own.
            "message:0:top:r2 turn:r2/0 prompt",
        ]
    );
}

/// `completes` names the call that started the work, wherever its turn is.
#[test]
fn what_says_work_ended_names_the_call_that_started_it() {
    let delivered = |status, meta| message("r1", "user", json!([task_result("T1", status)]), meta);
    let woken = json!({"turnGroup": "hidden-1", "hiddenPromptEvent": "Background task finished",
        "endedTasks": [{"call": "d1", "status": "completed"}]});
    let card = call(
        "d1",
        "CollabAgent",
        json!({"prompt": "look"}),
        Some(("Sub-agent completed", false)),
    );
    let completion = json!({"subagentFacts": {"d1": {"completion": "completed"}}});
    let launch = reply("a1", json!([delegate("d1", "T1")]));
    let goal = json!({"app": "com.apple.Notes", "goal": "Read the title"});
    let goal = task_card("d1", "mcp__mainframe__computer_run", goal, "T1");
    for (case, messages, expected) in [
        (
            "a delivered result, in the turn it opens",
            vec![
                user("u1"),
                launch.clone(),
                user("u2"),
                delivered("failed", Value::Null),
            ],
            "message:0:top:r1 turn:r1/0 prompt absorbedBy=[d1] completes=[{call:d1,status:failed}]",
        ),
        (
            "a delivered result of a goal in a Mac app",
            vec![
                user("u1"),
                reply("a1", json!([goal])),
                user("u2"),
                delivered("failed", Value::Null),
            ],
            "message:0:top:r1 turn:r1/0 prompt absorbedBy=[d1] completes=[{call:d1,status:failed}]",
        ),
        (
            "a result steered into the turn under way",
            vec![
                user("u1"),
                launch.clone(),
                user("u2"),
                delivered("completed", json!({"steered": true})),
            ],
            "message:0:top:r1 turn:u2/0 prompt absorbedBy=[d1] completes=[{call:d1,status:completed}]",
        ),
        (
            "the reply a notification woke, in a turn of its own",
            vec![
                user("u1"),
                launch,
                message("h1", "assistant", json!([text("It finished.")]), woken),
            ],
            "message:0:top:h1 turn:h1/0 answer completes=[{call:d1,status:completed}]",
        ),
        (
            "a Codex card's own completion",
            vec![
                user("u1"),
                message("a1", "assistant", json!([text("Go."), card]), completion),
            ],
            "tool:d1 turn:u1/0 work child=agent completes=[{call:d1,status:completed}]",
        ),
    ] {
        let got = lines(&messages);
        assert_eq!(got.last().unwrap(), expected, "{case}");
        let others = &got[..got.len() - 1];
        assert!(
            others.iter().all(|line| !line.contains("completes")),
            "{case}: {others:?}"
        );
    }
}
