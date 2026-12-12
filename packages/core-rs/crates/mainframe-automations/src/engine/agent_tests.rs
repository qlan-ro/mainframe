//! The ask_agent verb over `AgentPort`: the chat it asks for, and what each way that chat can end
//! does to the step and the run.

use serde_json::{Value, json};

use crate::domain::{AskAgentStep, ExpectedOutput, ExpectedOutputType, Step, WorktreeSpec};
use crate::ports::{AgentOutcome, AgentPortError, AgentRequest, WorktreeRequest};
use crate::store::{RunStatus, StepStatus};

use super::agent_test_support::{agent_rig, wait_for_run};
use super::test_support::{
    FakePorts, ask_agent_step, completed, empty_outputs, notify_step, text, token,
};

fn agent(edit: impl FnOnce(&mut AskAgentStep)) -> Step {
    let Step::AskAgent(mut step) = ask_agent_step("agent", false) else {
        unreachable!("ask_agent_step builds an AskAgent")
    };
    edit(&mut step);
    Step::AskAgent(step)
}

fn scope_choice() -> Vec<ExpectedOutput> {
    vec![ExpectedOutput {
        key: "scope".to_string(),
        output_type: ExpectedOutputType::Choice,
        options: Some(vec!["s".to_string(), "m".to_string()]),
    }]
}

#[tokio::test]
async fn a_step_asks_for_one_chat_and_parks_on_it() {
    let bare = agent(|step| step.prompt = vec![text("Fix "), token("trigger", "slug", None)]);
    let full = agent(|step| {
        step.adapter_id = Some("codex".to_string());
        step.model = Some("gpt-5.5".to_string());
        step.permission_mode = Some("acceptEdits".to_string());
        step.project_id = Some("proj-1".to_string());
        step.worktree = Some(WorktreeSpec {
            base_branch: Some("main".to_string()),
            branch_name: vec![text("auto/"), token("trigger", "slug", None)],
        });
        step.auto_approve = Some(vec!["git".to_string()]);
        step.timeout_minutes = Some(30);
        step.expects = Some(scope_choice());
        step.attachments = Some(vec!["/tmp/shot.png".to_string()]);
    });
    let bare_request = AgentRequest {
        prompt: "Fix fix-7".to_string(),
        adapter_id: "claude".to_string(),
        model: None,
        permission_mode: None,
        project_id: None,
        run_id: String::new(),
        worktree: None,
        auto_approve: None,
        timeout_minutes: None,
        expects: vec![],
        attachments: vec![],
    };
    let full_request = AgentRequest {
        prompt: "go\n\nEnd your final message with a JSON object matching this shape (and nothing \
                 after it): {\"scope\": one of [\"s\",\"m\"]}"
            .to_string(),
        adapter_id: "codex".to_string(),
        model: Some("gpt-5.5".to_string()),
        permission_mode: Some("acceptEdits".to_string()),
        project_id: Some("proj-1".to_string()),
        run_id: String::new(),
        worktree: Some(WorktreeRequest {
            base_branch: Some("main".to_string()),
            branch_name: "auto/fix-7".to_string(),
        }),
        auto_approve: Some(vec!["git".to_string()]),
        timeout_minutes: Some(30),
        expects: scope_choice(),
        attachments: vec!["/tmp/shot.png".to_string()],
    };
    for (step, mut request) in [(bare, bare_request), (full, full_request)] {
        let rig = agent_rig(FakePorts::default()).await;
        let parked = rig.run(vec![step], json!({"slug": "fix-7"})).await;

        let adapter = request.adapter_id.clone();
        let has_deadline = request.timeout_minutes.is_some();
        request.run_id = parked.id.clone();
        assert_eq!(rig.port.started_requests(), [request], "{adapter}");
        let entry = &parked.checkpoint.steps["agent"];
        assert_eq!(parked.status, RunStatus::Waiting, "{adapter}");
        assert_eq!(entry.status, StepStatus::Waiting, "{adapter}");
        assert_eq!(entry.chat_id.as_deref(), Some("chat-1"), "{adapter}");
        assert_eq!(
            parked.checkpoint.wake_at.is_some(),
            has_deadline,
            "{adapter}"
        );
    }
}

#[tokio::test]
async fn a_chat_that_never_starts_fails_the_run_without_a_wait() {
    let rig = agent_rig(FakePorts::default()).await;
    *rig.port.start_error.lock().unwrap() = Some("no project".to_string());
    let finished = rig
        .run(vec![ask_agent_step("agent", false)], json!({}))
        .await;
    assert_eq!(finished.status, RunStatus::Failed);
    assert_eq!(finished.checkpoint.error.as_deref(), Some("no project"));
    assert!(rig.port.watch_calls.lock().unwrap().is_empty());
}

#[tokio::test]
async fn the_way_a_chat_ends_decides_the_step_and_whether_the_run_goes_on() {
    struct Case {
        name: &'static str,
        keep_going: bool,
        expects: Option<Vec<ExpectedOutput>>,
        outcomes: Vec<AgentOutcome>,
        /// The step's outputs, or its error.
        step: Result<Value, &'static str>,
        corrections: usize,
    }
    let says = |text: &str| AgentOutcome::Completed {
        final_text: text.to_string(),
    };
    let case = |name, outcomes, step| Case {
        name,
        keep_going: false,
        expects: None,
        outcomes,
        step,
        corrections: 0,
    };
    let expecting = |name, outcomes, step, corrections| Case {
        expects: Some(scope_choice()),
        corrections,
        ..case(name, outcomes, step)
    };
    let cases = [
        case(
            "completed",
            vec![says("all done")],
            Ok(json!({"result": "all done", "chatId": "chat-1"})),
        ),
        case(
            "errored",
            vec![AgentOutcome::Errored],
            Err("agent chat error"),
        ),
        Case {
            keep_going: true,
            ..case(
                "interrupted with keepGoing",
                vec![AgentOutcome::Interrupted],
                Err("agent chat interrupted"),
            )
        },
        expecting(
            "the expected JSON",
            vec![says("sized {\"scope\": \"s\"}")],
            Ok(json!({"result": "sized {\"scope\": \"s\"}", "chatId": "chat-1", "scope": "s"})),
            0,
        ),
        expecting(
            "the expected JSON after one correction",
            vec![says("forgot it"), says("{\"scope\": \"m\"}")],
            Ok(json!({"result": "{\"scope\": \"m\"}", "chatId": "chat-1", "scope": "m"})),
            1,
        ),
        expecting(
            "no expected JSON after one correction",
            vec![says("forgot it"), says("still wrong")],
            Err("agent did not return the expected JSON: no JSON object found in the response"),
            1,
        ),
    ];
    for case in cases {
        let name = case.name;
        let rig = agent_rig(FakePorts {
            notify: Box::new(|_, _| completed(empty_outputs())),
            ..FakePorts::default()
        })
        .await;
        let step = agent(|step| {
            step.keep_going = case.keep_going;
            step.expects = case.expects;
        });
        let parked = rig
            .run(vec![step, notify_step("next", vec![])], json!({}))
            .await;
        for outcome in case.outcomes {
            rig.port.complete("chat-1", Ok(outcome));
        }
        let finished = wait_for_run(&rig.h.store, &parked.id, |r| r.status.is_terminal()).await;

        let entry = &finished.checkpoint.steps["agent"];
        let outputs = entry.outputs.clone().map(Value::Object);
        assert_eq!(outputs.as_ref(), case.step.as_ref().ok(), "{name}");
        assert_eq!(
            entry.error.as_deref(),
            case.step.as_ref().err().copied(),
            "{name}"
        );
        let (step_status, goes_on) = match case.step {
            Ok(_) => (StepStatus::Succeeded, true),
            Err(_) => (StepStatus::Failed, case.keep_going),
        };
        assert_eq!(entry.status, step_status, "{name}");
        assert_eq!(
            finished.checkpoint.steps.contains_key("next"),
            goes_on,
            "{name}"
        );
        let (run_status, run_error) = match goes_on {
            true => (RunStatus::Succeeded, None),
            false => (RunStatus::Failed, entry.error.clone()),
        };
        assert_eq!(finished.status, run_status, "{name}");
        assert_eq!(finished.checkpoint.error, run_error, "{name}");

        let corrections = rig.port.retry_calls.lock().unwrap().clone();
        assert_eq!(corrections.len(), case.corrections, "{name}");
        for (chat, message) in corrections {
            assert_eq!(chat, "chat-1", "{name}");
            let reason = "That response didn't include the expected JSON (no JSON object found in \
                          the response).";
            assert!(message.starts_with(reason), "{name}: {message}");
        }

        // A second ending for a chat nobody waits on any more changes nothing.
        let late = Err(AgentPortError("boom".to_string()));
        rig._verb.settle("chat-1", late).await;
        assert_eq!(rig.reload(&finished).await, finished, "{name}");
    }
}
