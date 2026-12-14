//! A resume leaves the client holding the session's current plans, sent
//! ahead of the reply with or without history.

use mainframe_types::adapter::ControlRequest;
use mainframe_types::chat::{TodoItem, TodoStatus};

use super::*;

struct PlanGatePort(Vec<ControlRequest>);

impl ResumePort for PlanGatePort {
    fn resume_snapshot<'a>(&'a self, _session_id: &'a str) -> BoxFuture<'a, ResumeSnapshot> {
        Box::pin(async {
            ResumeSnapshot {
                messages: Vec::new(),
                streaming: None,
                pending: self.0.clone(),
            }
        })
    }

    fn is_running(&self, _session_id: &str) -> bool {
        false
    }
}

fn plan_gate() -> ControlRequest {
    ControlRequest {
        request_id: "req-7".into(),
        tool_use_id: "tool-7".into(),
        tool_name: "ExitPlanMode".into(),
        input: [("plan".to_string(), json!("## Plan"))].into(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    }
}

async fn chat_with_steps(ctx: &Arc<AppCtx>, steps: Vec<TodoItem>) -> String {
    ctx.core
        .db
        .call(move |db| {
            let project = db.projects.create("/tmp/plans", None)?;
            let chat = db.chats.create(&mainframe_types::chat::NewChat {
                project_id: project.id,
                adapter_id: "claude".into(),
                ..Default::default()
            })?;
            db.chats.update_todos(&chat.id, &steps)?;
            Ok(chat.id)
        })
        .await
        .unwrap()
}

fn step(content: &str) -> TodoItem {
    TodoItem {
        content: content.into(),
        status: TodoStatus::InProgress,
        active_form: content.into(),
        priority: None,
    }
}

const PLANS: [&str; 2] = ["update:plan_update", "update:plan_update"];
const HISTORY: [&str; 3] = ["update:replay_complete", "update:state_update", "reply"];
const STATE: [&str; 2] = ["update:state_update", "reply"];
const GATE: &str = "session/request_permission";

/// With plans: the step list and the waiting proposal. Without: the step list
/// was emptied, which only a client keeping its earlier content must hear.
#[tokio::test]
async fn a_resume_sends_the_current_plans_before_its_reply() {
    let cases: [(&str, Value, bool, Vec<&str>); 4] = [
        (
            "history",
            json!({ "type": "start" }),
            true,
            [&PLANS[..], &HISTORY, &[GATE]].concat(),
        ),
        (
            "state only",
            Value::Null,
            true,
            [&PLANS[..], &STATE, &[GATE]].concat(),
        ),
        (
            "emptied",
            json!({ "type": "start" }),
            false,
            HISTORY.to_vec(),
        ),
        (
            "emptied, state only",
            Value::Null,
            false,
            [&["update:plan_removed"][..], &STATE].concat(),
        ),
    ];
    for (name, cursor, plans, expected) in cases {
        let ctx = AppCtx::test_ctx();
        let steps = if plans {
            vec![step("Ship")]
        } else {
            Vec::new()
        };
        let chat_id = chat_with_steps(&ctx, steps).await;
        let (_id, connection, mut rx) = ctx.chat.facade_hub.register("mock-cli".into());
        let mut request = resume_request(1, &chat_id);
        request.params.as_mut().unwrap()["replayFrom"] = cursor.clone();
        let port = PlanGatePort(plans.then(plan_gate).into_iter().collect());
        start_resume(request, &ctx, &connection, Arc::new(port));

        let frames = drain(&mut rx).await;
        assert_eq!(
            frames.iter().map(frame_kind).collect::<Vec<_>>(),
            expected,
            "{name}"
        );
        let update = |i: usize| &frames[i]["params"]["update"];
        if plans {
            assert_eq!(update(0)["plan"]["planId"], "todos", "{name}");
            assert_eq!(update(0)["plan"]["entries"][0]["content"], "Ship", "{name}");
            assert_eq!(update(1)["plan"]["planId"], "plan-proposal-req-7", "{name}");
            assert_eq!(update(1)["plan"]["content"], "## Plan", "{name}");
        } else if cursor.is_null() {
            assert_eq!(update(0)["planId"], "todos", "{name}");
        }
    }
}
