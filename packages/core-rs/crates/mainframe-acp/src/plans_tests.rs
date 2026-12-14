use std::collections::HashMap;

use mainframe_types::adapter::ControlRequest;
use mainframe_types::chat::{TodoItem, TodoPriority, TodoStatus};
use serde_json::{Value, json};

use super::*;

fn todo(content: &str, status: TodoStatus, active_form: &str) -> TodoItem {
    TodoItem {
        content: content.into(),
        status,
        active_form: active_form.into(),
        priority: None,
    }
}

fn gate(tool_name: &str, input: Value) -> ControlRequest {
    ControlRequest {
        request_id: "req-1".into(),
        tool_name: tool_name.into(),
        tool_use_id: "tu-1".into(),
        input: serde_json::from_value::<HashMap<String, Value>>(input).unwrap(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    }
}

fn wire(update: SessionUpdate) -> Value {
    serde_json::to_value(notification("chat-1", update)).unwrap()
}

#[test]
fn a_step_list_is_one_items_plan_with_the_running_wording_kept_aside() {
    let todos = [
        todo(
            "Read the parser",
            TodoStatus::Completed,
            "Reading the parser",
        ),
        todo("Run tests", TodoStatus::InProgress, "Running tests"),
        todo("Ship", TodoStatus::Pending, "Ship"),
    ];
    assert_eq!(
        wire(todo_plan(&todos)),
        json!({
            "jsonrpc": "2.0",
            "method": "session/update",
            "params": {
                "sessionId": "chat-1",
                "update": {
                    "sessionUpdate": "plan_update",
                    "plan": {
                        "type": "items",
                        "planId": "todos",
                        "entries": [
                            { "content": "Read the parser", "priority": "medium", "status": "completed",
                              "_meta": { "_mainframe.dev": { "activeForm": "Reading the parser" } } },
                            { "content": "Run tests", "priority": "medium", "status": "in_progress",
                              "_meta": { "_mainframe.dev": { "activeForm": "Running tests" } } },
                            { "content": "Ship", "priority": "medium", "status": "pending" }
                        ]
                    }
                }
            }
        })
    );
}

#[test]
fn a_ranked_step_keeps_the_provider_priority() {
    let mut urgent = todo("Fix the leak", TodoStatus::Pending, "");
    urgent.priority = Some(TodoPriority::High);
    let mut later = todo("Tidy", TodoStatus::Pending, "");
    later.priority = Some(TodoPriority::Low);
    let plan = wire(todo_plan(&[urgent, later]));
    let entries = &plan["params"]["update"]["plan"]["entries"];
    assert_eq!(entries[0]["priority"], json!("high"));
    assert_eq!(entries[1]["priority"], json!("low"));
    assert!(entries[0].get("_meta").is_none());
}

#[test]
fn an_emptied_step_list_removes_its_plan() {
    assert_eq!(
        wire(todo_plan(&[]))["params"]["update"],
        json!({ "sessionUpdate": "plan_removed", "planId": "todos" })
    );
}

#[test]
fn an_exit_plan_mode_gate_proposes_its_markdown_plan_under_its_own_id() {
    let request = gate(
        "ExitPlanMode",
        json!({ "plan": "## Steps\n- [ ] Refactor\n" }),
    );
    assert_eq!(
        wire(proposal(&request).unwrap())["params"]["update"],
        json!({
            "sessionUpdate": "plan_update",
            "plan": { "type": "markdown", "planId": "plan-proposal-req-1", "content": "## Steps\n- [ ] Refactor" }
        })
    );
    assert_eq!(
        wire(proposal_removed("req-1"))["params"]["update"],
        json!({ "sessionUpdate": "plan_removed", "planId": "plan-proposal-req-1" })
    );
}

#[test]
fn only_an_exit_plan_mode_gate_with_a_plan_proposes_one() {
    for (name, request) in [
        ("another tool", gate("Bash", json!({ "plan": "rm -rf" }))),
        (
            "a blank plan",
            gate("ExitPlanMode", json!({ "plan": "  \n" })),
        ),
        ("no plan", gate("ExitPlanMode", json!({}))),
        (
            "a plan that is not text",
            gate("ExitPlanMode", json!({ "plan": ["a"] })),
        ),
    ] {
        assert!(proposal(&request).is_none(), "{name}");
    }
}

#[test]
fn a_resume_synchronizes_the_step_list_then_the_waiting_proposal() {
    let todos = [todo("Run tests", TodoStatus::Pending, "Running tests")];
    let request = gate("ExitPlanMode", json!({ "plan": "Do it" }));
    let ids = |updates: Vec<SessionUpdate>| -> Vec<String> {
        updates
            .into_iter()
            .map(|update| match update {
                SessionUpdate::PlanUpdate(update) => update.plan.plan_id().to_string(),
                SessionUpdate::PlanRemoved(removed) => format!("-{}", removed.plan_id),
                other => panic!("not a plan: {other:?}"),
            })
            .collect()
    };
    for keeps_earlier in [false, true] {
        assert_eq!(
            ids(current(
                Some(&todos),
                std::slice::from_ref(&request),
                keeps_earlier
            )),
            ["todos", "plan-proposal-req-1"]
        );
        let no_list = current(None, &[gate("Bash", json!({}))], keeps_earlier);
        assert!(no_list.is_empty(), "a session that never had a list");
    }
    assert!(
        current(Some(&[]), &[], false).is_empty(),
        "a fresh client holds nothing"
    );
    assert_eq!(
        ids(current(Some(&[]), &[], true)),
        ["-todos"],
        "a client keeping its earlier content drops a list emptied meanwhile"
    );
}
