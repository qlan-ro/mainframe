//! What Mainframe answers for a chat in Unattended, and what it still asks the person.

use super::*;
use crate::events::tests::RecordingSink;
use ExecutionMode::{AcceptEdits, Auto, Default as Interactive, Yolo};
use Step::{Grant, Plan, Report, Switch};

/// Something that moves the mode of a running chat.
#[derive(Debug, Clone, Copy)]
enum Step {
    Switch(ExecutionMode),
    Plan(bool),
    /// The CLI says which mode it runs in.
    Report(&'static str),
    /// The person's answer to a prompt sets a mode.
    Grant(&'static str),
}

const UNATTENDED: [Step; 2] = [Switch(Yolo), Report("bypassPermissions")];

struct Chat {
    session: Arc<ClaudeSession>,
    stdin: mpsc::Receiver<Vec<u8>>,
    sink: RecordingSink,
}

impl Chat {
    async fn after(steps: &[Step]) -> Self {
        let session = session();
        let stdin = spawned_with_stdin(&session);
        session.marks_own_asks.store(true, Ordering::SeqCst);
        let sink = RecordingSink::default();
        let mut chat = Self {
            session,
            stdin,
            sink,
        };
        for step in steps {
            chat.take(*step).await;
        }
        chat
    }

    async fn take(&mut self, step: Step) {
        let s = &self.session;
        match step {
            Switch(mode) => s.set_permission_mode(mode).await.unwrap(),
            Plan(on) => s.set_plan_mode(on).await.unwrap(),
            Report(mode) => {
                self.feed(json!({"type": "system", "subtype": "status", "permissionMode": mode}))
            }
            Grant(mode) => {
                let update = json!({"type": "setMode", "mode": mode, "destination": "session"});
                let answer = json!({
                    "requestId": "earlier", "toolUseId": "earlier", "behavior": "allow",
                    "updatedPermissions": [update]
                });
                let answer = serde_json::from_value(answer).unwrap();
                s.respond_to_permission(answer).await.unwrap();
            }
        }
    }

    fn feed(&self, event: Value) {
        crate::events::handle_stdout(&self.session, format!("{event}\n").as_bytes(), &self.sink);
    }

    /// Whether `request` was allowed. Either it was, or the person was asked.
    fn allows(&mut self, request: Value) -> bool {
        while self.stdin.try_recv().is_ok() {}
        self.feed(json!({"type": "control_request", "request_id": "req-1", "request": request}));
        let written = self.stdin.try_recv().ok();
        let asked = self.sink.all("on_permission").len();
        assert_eq!(asked, usize::from(written.is_none()), "{request}");
        let Some(line) = written else { return false };
        let line: Value = serde_json::from_slice(&line).unwrap();
        assert_eq!(line, allowed_once(&request["input"]));
        true
    }
}

fn allowed_once(input: &Value) -> Value {
    json!({
        "type": "control_response",
        "response": {
            "subtype": "success",
            "request_id": "req-1",
            "response": {"behavior": "allow", "toolUseID": "tu-1", "updatedInput": input}
        }
    })
}

fn safety_check(tool: &str, fields: Value) -> Value {
    let mut request = json!({
        "subtype": "can_use_tool", "tool_name": tool, "tool_use_id": "tu-1",
        "input": {"command": "rm -rf ~/build", "nested": {"kept": [1, null]}},
        "permission_suggestions": [
            {"type": "setMode", "mode": "acceptEdits", "destination": "session"}
        ],
        "decision_reason": "This could remove files", "decision_reason_type": "safetyCheck"
    });
    let fields = fields.as_object().unwrap().clone();
    request.as_object_mut().unwrap().extend(fields);
    request
}

#[tokio::test]
async fn unattended_allows_a_safety_check_and_asks_about_everything_else() {
    let rule = json!({"source": "userSettings", "tool_name": "Bash", "rule_content": "rm:*"});
    #[rustfmt::skip]
    let mut cases = vec![
        ("Bash", json!({}), true),
        ("Edit", json!({}), true),
        ("mcp__files__write", json!({}), true),
        ("Bash", json!({"agent_id": "a1"}), true),
        ("AskUserQuestion", json!({}), false),
        ("ExitPlanMode", json!({}), false),
        ("", json!({}), false),
        ("Bash", json!({"decision_reason_code": "wide_removal"}), true),
        ("Bash", json!({"decision_reason_code": "outside_reads_blocked"}), false),
        ("Bash", json!({"decision_reason_code": "org_ask_ceiling"}), false),
        ("Bash", json!({"decision_reason_code": "new_code"}), false),
        ("Bash", json!({"decision_reason_code": 1}), false),
        ("Bash", json!({"matched_ask_rule": rule}), false),
        ("Bash", json!({"matched_ask_rule": rule, "agent_id": "a1"}), false),
        ("Bash", json!({"matched_ask_rule": false}), false),
        ("Bash", json!({"hook_asked": true}), false),
        ("Bash", json!({"hook_asked": "false"}), false),
        ("Bash", json!({"requires_user_interaction": true}), false),
        ("Bash", json!({"requires_user_interaction": {}}), false),
        ("Bash", json!({
            "matched_ask_rule": null, "hook_asked": null,
            "requires_user_interaction": null, "decision_reason_code": null
        }), true),
        ("Bash", json!({"hook_asked": false, "requires_user_interaction": false}), true),
    ];
    #[rustfmt::skip]
    let other_reasons = [
        json!("rule"), json!("mode"), json!("subcommandResults"), json!("permissionPromptTool"),
        json!("hook"), json!("asyncAgent"), json!("sandboxOverride"), json!("classifier"),
        json!("workingDir"), json!("other"), json!("safetycheck"), json!("new"), json!(1), Value::Null,
    ];
    for reason in other_reasons {
        for tool in ["Bash", "Edit", "mcp__files__write"] {
            cases.push((tool, json!({"decision_reason_type": reason}), false));
        }
    }
    for (tool, fields, allowed) in cases {
        let mut chat = Chat::after(&UNATTENDED).await;
        let case = format!("{tool} {fields}");
        assert_eq!(chat.allows(safety_check(tool, fields)), allowed, "{case}");
    }

    let mut chat = Chat::after(&UNATTENDED).await;
    let mut untyped = safety_check("Bash", json!({}));
    untyped
        .as_object_mut()
        .unwrap()
        .remove("decision_reason_type");
    assert!(!chat.allows(untyped), "no reason type");
}

#[tokio::test(start_paused = true)]
async fn a_safety_check_is_allowed_only_while_unattended_is_in_force() {
    let bypass = Report("bypassPermissions");
    #[rustfmt::skip]
    let cases = [
        ("Unattended", vec![], true),
        ("Interactive", vec![Switch(Interactive), Report("default")], false),
        ("Auto-Edits", vec![Switch(AcceptEdits), Report("acceptEdits")], false),
        ("Auto", vec![Switch(Auto), Report("auto")], false),
        ("planning", vec![Plan(true), Report("plan")], false),
        ("the agent began a plan", vec![Report("plan")], false),
        ("Claude turned Unattended down", vec![Report("default")], false),
        ("Interactive, not reported yet", vec![Switch(Interactive)], false),
        ("Auto-Edits, not reported yet", vec![Switch(AcceptEdits)], false),
        ("Auto, not reported yet", vec![Switch(Auto)], false),
        ("planning, not reported yet", vec![Plan(true)], false),
        ("a prompt granted Auto-Edits, not reported yet", vec![Grant("acceptEdits")], false),
        ("a prompt granted plan mode, not reported yet", vec![Grant("plan")], false),
        ("back, not reported yet", vec![Switch(Interactive), Report("default"), Switch(Yolo)], false),
        ("back", vec![Switch(Interactive), Report("default"), Switch(Yolo), bypass], true),
        ("back from Auto", vec![Switch(Auto), Report("auto"), Switch(Yolo), bypass], true),
        ("back from a plan", vec![Plan(true), Report("plan"), Plan(false), bypass], true),
        ("a plan approved into Unattended", vec![Plan(true), Report("plan"), Switch(Yolo), bypass], true),
    ];
    for (case, steps, allowed) in cases {
        let mut chat = Chat::after(&UNATTENDED).await;
        for step in steps {
            chat.take(step).await;
        }
        let request = safety_check("Bash", json!({}));
        assert_eq!(chat.allows(request), allowed, "{case}");
    }

    let mut unreported = Chat::after(&UNATTENDED[..1]).await;
    let request = safety_check("Bash", json!({}));
    assert!(!unreported.allows(request), "no mode reported yet");
}

#[tokio::test]
async fn a_failed_switch_to_auto_leaves_the_chat_asking() {
    let mut chat = Chat::after(&UNATTENDED).await;
    // Room for the plan guard and `default`, but not for the request for Auto.
    let (tx, rx) = StdinTx::channel(2);
    chat.session.set_stdin_for_test(Some(tx));
    chat.stdin = rx;
    let failed = chat.session.set_permission_mode(Auto).await;
    assert!(matches!(failed, Err(AdapterError::StdinFull(_))));
    let base = chat.session.base_permission_mode.lock_recover().clone();
    assert_eq!(base, "bypassPermissions");
    assert!(!chat.allows(safety_check("Bash", json!({}))));
}

#[tokio::test]
async fn an_answer_that_cannot_be_written_asks_the_person() {
    for closed in [false, true] {
        let chat = Chat::after(&UNATTENDED).await;
        let (tx, rx) = StdinTx::channel(1);
        tx.try_write(b"backlog".to_vec()).unwrap();
        chat.session.set_stdin_for_test(Some(tx));
        let _held = (!closed).then_some(rx);
        let request = safety_check("Bash", json!({}));
        chat.feed(json!({"type": "control_request", "request_id": "req-1", "request": request}));
        let asked = chat.sink.all("on_permission");
        assert_eq!(asked.len(), 1, "closed: {closed}");
        assert_eq!(asked[0]["request"]["requestId"], "req-1");
    }
}
