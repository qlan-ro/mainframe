//! What Mainframe answers for a chat in Unattended, and what it still asks the person.

use super::*;
use crate::events::tests::RecordingSink;
use Answer::{Allowed, Asked, Refused};
use ExecutionMode::{AcceptEdits, Auto, Default as Interactive, Yolo};
use Step::{Grant, Omit, Plan, Report, Switch};

/// Something that moves the mode of a running chat.
#[derive(Debug, Clone, Copy)]
enum Step {
    Switch(ExecutionMode),
    Plan(bool),
    /// The CLI says which mode it runs in.
    Report(&'static str),
    /// An event of this subtype that names no mode.
    Omit(&'static str),
    /// The person's answer to a prompt sets a mode.
    Grant(&'static str),
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Answer {
    Allowed,
    Refused,
    Asked,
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
        session.reports_user_asks.store(true, Ordering::SeqCst);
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
            Omit(subtype) => self.feed(json!({"type": "system", "subtype": subtype})),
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

    fn allows(&mut self, request: Value) -> bool {
        self.answer_to(request) == Allowed
    }

    fn answer_to(&mut self, request: Value) -> Answer {
        while self.stdin.try_recv().is_ok() {}
        self.feed(json!({"type": "control_request", "request_id": "req-1", "request": request}));
        let written = self.stdin.try_recv().ok();
        let asked = self.sink.all("on_permission").len();
        assert_eq!(asked, usize::from(written.is_none()), "{request}");
        let Some(line) = written else { return Asked };
        let line: Value = serde_json::from_slice(&line).unwrap();
        if line["response"]["response"]["behavior"] == "allow" {
            assert_eq!(line, allowed_once(&request["input"]));
            return Allowed;
        }
        assert_eq!(line, shell::refused_with_advice());
        Refused
    }
}

fn allowed_once(input: &Value) -> Value {
    answered(json!({"behavior": "allow", "toolUseID": "tu-1", "updatedInput": input}))
}

fn answered(answer: Value) -> Value {
    json!({
        "type": "control_response",
        "response": {"subtype": "success", "request_id": "req-1", "response": answer}
    })
}

fn safety_check(tool: &str, fields: Value) -> Value {
    let mut request = json!({
        "subtype": "can_use_tool", "tool_name": tool, "tool_use_id": "tu-1",
        "input": {"command": "echo ${(M)F:#x}", "nested": {"kept": [1, null]}},
        "permission_suggestions": [
            {"type": "setMode", "mode": "acceptEdits", "destination": "session"}
        ],
        "decision_reason": "This may not be what it seems", "decision_reason_type": "safetyCheck"
    });
    let fields = fields.as_object().unwrap().clone();
    request.as_object_mut().unwrap().extend(fields);
    request
}

#[tokio::test]
async fn only_a_plain_safety_check_is_allowed_whatever_the_tool() {
    #[rustfmt::skip]
    let reasons = [
        "safetyCheck", "rule", "mode", "subcommandResults", "permissionPromptTool", "hook",
        "asyncAgent", "sandboxOverride", "classifier", "workingDir", "other", "safetycheck", "new",
    ];
    let mut reasons: Vec<_> = reasons.map(|reason| json!(reason)).into();
    reasons.extend([json!(1), Value::Null]);
    let tools = [
        ("Bash", true),
        ("Edit", true),
        ("mcp__files__write", true),
        ("AskUserQuestion", false),
        ("ExitPlanMode", false),
        ("", false),
    ];
    for reason in &reasons {
        for (tool, allowable) in tools {
            let mut chat = Chat::after(&UNATTENDED).await;
            let request = safety_check(tool, json!({"decision_reason_type": reason}));
            let allowed = allowable && reason == "safetyCheck";
            assert_eq!(chat.allows(request), allowed, "{tool} {reason}");
        }
    }

    let mut chat = Chat::after(&UNATTENDED).await;
    let mut untyped = safety_check("Bash", json!({}));
    let fields = untyped.as_object_mut().unwrap();
    fields.remove("decision_reason_type");
    assert!(!chat.allows(untyped), "no reason type");
}

#[tokio::test]
async fn a_safety_check_that_something_else_asked_about_too_is_not_allowed() {
    let rule = json!({"source": "userSettings", "tool_name": "Bash", "rule_content": "rm:*"});
    #[rustfmt::skip]
    let cases = [
        (json!({"agent_id": "a1"}), true),
        (json!({"decision_reason_code": "outside_reads_blocked"}), false),
        (json!({"decision_reason_code": "org_ask_ceiling"}), false),
        (json!({"decision_reason_code": "new_code"}), false),
        (json!({"decision_reason_code": 1}), false),
        (json!({"matched_ask_rule": rule}), false),
        (json!({"matched_ask_rule": rule, "agent_id": "a1"}), false),
        (json!({"matched_ask_rule": false}), false),
        (json!({"hook_asked": true}), false),
        (json!({"hook_asked": "false"}), false),
        (json!({"requires_user_interaction": true}), false),
        (json!({"requires_user_interaction": {}}), false),
        (json!({"matched_ask_rule": null, "decision_reason_code": null}), true),
        (json!({"hook_asked": null, "requires_user_interaction": null}), true),
        (json!({"hook_asked": false, "requires_user_interaction": false}), true),
    ];
    for (fields, allowed) in cases {
        let mut chat = Chat::after(&UNATTENDED).await;
        let request = safety_check("Bash", fields.clone());
        assert_eq!(chat.allows(request), allowed, "{fields}");
    }
}

#[tokio::test(start_paused = true)]
async fn a_safety_check_is_allowed_only_while_unattended_is_in_force() {
    let bypass = Report("bypassPermissions");
    #[rustfmt::skip]
    let cases = [
        ("Unattended", vec![], true),
        ("Unattended, chosen again", vec![Switch(Yolo)], true),
        ("a status that names no mode", vec![Omit("status")], true),
        ("a mode Mainframe doesn't know", vec![Report("new")], false),
        ("an init that names no mode", vec![Omit("init")], false),
        ("an unknown mode, then Unattended", vec![Report("new"), bypass], true),
        ("there and back, not reported yet", vec![Switch(Interactive), Switch(Yolo)], false),
        ("there and back, half reported", vec![Switch(Interactive), Switch(Yolo), Report("default")], false),
        ("there and back", vec![Switch(Interactive), Switch(Yolo), Report("default"), bypass], true),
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
    let mut wrong = Vec::new();
    for (case, steps, allowed) in cases {
        let mut chat = Chat::after(&UNATTENDED).await;
        for step in steps {
            chat.take(step).await;
        }
        let request = safety_check("Bash", json!({}));
        if chat.allows(request) != allowed {
            wrong.push(case);
        }
    }
    assert!(wrong.is_empty(), "{wrong:#?}");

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
    chat.session.set_permission_mode(Auto).await.unwrap_err();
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

#[cfg(unix)]
#[tokio::test]
async fn a_launched_chat_allows_a_safety_check_only_on_a_version_that_reports_the_persons_asks() {
    const SCRIPT: &str = "[ \"$1\" = --version ] && exec cat \"$0.version\"\nexec sleep 30";
    for (version, plan, allowed) in [
        ("2.1.345 (Claude Code)", false, true),
        ("2.1.345 (Claude Code)", true, false),
        ("2.1.344 (Claude Code)", false, false),
        ("unreadable", false, false),
    ] {
        let dir = tempfile::tempdir().unwrap();
        let cli = dir.path().join("claude");
        std::fs::write(dir.path().join("claude.version"), version).unwrap();
        mainframe_runtime::test_support::write_shell_script(&cli, SCRIPT).unwrap();
        let session = session_in(dir.path().to_str().unwrap());
        let mut options = spawn_opts(Some(Yolo));
        options.plan_mode = Some(plan);
        options.executable_path = Some(cli.to_str().unwrap().into());
        session.spawn(options, None).await.unwrap();
        let (tx, stdin) = StdinTx::channel(1);
        session.set_stdin_for_test(Some(tx));
        let sink = RecordingSink::default();
        let mut chat = Chat {
            session,
            stdin,
            sink,
        };
        let mode = if plan { "plan" } else { "bypassPermissions" };
        chat.feed(json!({"type": "system", "subtype": "init", "permissionMode": mode}));
        let request = safety_check("Bash", json!({}));
        assert_eq!(chat.allows(request), allowed, "{version}, plan: {plan}");
        chat.session.kill().await.unwrap();
    }
}

#[path = "session_tests_unattended_shell.rs"]
mod shell;
