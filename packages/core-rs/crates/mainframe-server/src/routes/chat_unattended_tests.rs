//! Time is given to the daemon, never waited for.
use std::sync::Arc;

use mainframe_types::adapter::ControlRequest;
use mainframe_types::chat::Chat;
use mainframe_types::settings::ExecutionMode;
use mainframe_types::time::now_ms;
use mainframe_types::unattended::QUESTION_WAIT_MS;
use serde_json::{Value, json};

use crate::chat_test_support::{LiveStub, StubAdapter};
use crate::ctx::AppCtx;
use crate::routes::route_test_support::{RouteClient, create_chat, create_project, new_chat};

struct Away {
    client: RouteClient,
    live: Arc<LiveStub>,
    chat: String,
}

fn questions() -> Value {
    json!({ "questions": [
        { "question": "Which table?", "options": [{ "label": "New (Recommended)" }, { "label": "Old" }] },
        { "question": "Which name?", "options": [{ "label": "Orders" }] },
    ] })
}

impl Away {
    async fn in_mode(mode: &str) -> Self {
        let adapter = StubAdapter::live("claude");
        let live = adapter.live.clone().unwrap();
        let ctx = AppCtx::test_ctx();
        ctx.core.adapter_registry.register(adapter);
        let client = RouteClient::start(ctx).await;
        let project = create_project(&client.ctx, "default").await;
        let mut chat = new_chat(&project.id);
        chat.permission_mode = Some(mode.into());
        let chat = create_chat(&client.ctx, chat).await.id;
        let sent =
            client
                .ctx
                .chat
                .chat_manager
                .send_message(&chat, "Move the invoices", None, None);
        sent.await.unwrap();
        Self { client, live, chat }
    }

    fn ask(&self, id: &str, tool: &str) {
        self.live.sink(&self.chat).on_permission(ControlRequest {
            request_id: id.into(),
            tool_name: tool.into(),
            tool_use_id: format!("toolu_{id}"),
            input: serde_json::from_value(questions()).unwrap(),
            suggestions: vec![],
            decision_reason: None,
            options: None,
        });
    }

    fn chat(&self) -> Chat {
        self.client
            .ctx
            .chat
            .chat_manager
            .get_chat(&self.chat)
            .unwrap()
    }

    async fn after(&self, wait: i64) {
        let chats = &self.client.ctx.chat.chat_manager;
        chats.go_on_unattended(now_ms() + wait).await;
    }

    fn answered(&self) -> Vec<String> {
        let answers = self.live.answers();
        answers
            .into_iter()
            .map(|answer| answer.request_id)
            .collect()
    }

    fn route(&self, rest: &str) -> String {
        format!("POST /api/chats/{}/{rest}", self.chat)
    }
}

#[tokio::test]
async fn an_unanswered_question_goes_on_after_ten_minutes_and_its_answer_can_be_changed() {
    let away = Away::in_mode("yolo").await;
    away.ask("q1", "AskUserQuestion");
    let clock = away.chat().question_clocks["q1"];
    assert!((clock - now_ms() - QUESTION_WAIT_MS).abs() < 5_000);

    away.after(QUESTION_WAIT_MS - 10_000).await;
    assert!(away.answered().is_empty());
    away.after(QUESTION_WAIT_MS).await;
    assert_eq!(away.answered(), ["q1"]);
    let chat = away.chat();
    assert!(chat.question_clocks.is_empty());
    let decided: Vec<_> = chat.decided_alone.iter().map(|one| &one.answers).collect();
    assert_eq!(decided, [&vec!["New".to_owned()], &vec![]]);

    let change = away.route("decisions/q1-0");
    away.client.data(&change, json!({ "answer": "Old" })).await;
    let steered = away.live.steered();
    let text = &steered.last().unwrap().1;
    assert!(
        text.contains("> Which table?") && text.ends_with("Old"),
        "{text}"
    );
    let left: Vec<_> = away
        .chat()
        .decided_alone
        .into_iter()
        .map(|one| one.id)
        .collect();
    assert_eq!(left, ["q1-1"]);
    let gone = away.client.send(&change, json!({ "answer": "Old" })).await;
    assert_eq!(gone.0, 404);

    away.client
        .ctx
        .chat
        .chat_manager
        .person_wrote(&away.chat, "2026-12-30T10:00:00.000Z");
    assert!(away.chat().decided_alone.is_empty());
}

#[tokio::test]
async fn writing_in_a_side_chat_counts_for_the_session_it_belongs_to() {
    let away = Away::in_mode("yolo").await;
    let open = format!("POST /api/chats/{}/side-chat", away.chat);
    let side = away.client.data(&open, "").await["id"].clone();
    let manager = &away.client.ctx.chat.chat_manager;
    let at = "2026-12-30T10:00:00.000Z";
    manager.person_wrote(side.as_str().unwrap(), at);
    assert_eq!(away.chat().last_written_at.as_deref(), Some(at));
}

#[tokio::test]
async fn wait_for_me_and_every_request_that_is_no_question_wait_for_the_person() {
    let away = Away::in_mode("yolo").await;
    away.ask("q1", "AskUserQuestion");
    let wait = away.route("questions/q1/wait");
    away.client.data(&wait, "").await;
    assert!(away.chat().question_clocks.is_empty());
    assert_eq!(away.client.send(&wait, "").await.0, 404);
    away.after(QUESTION_WAIT_MS * 9).await;
    assert!(away.answered().is_empty());

    for tool in ["Bash", "ExitPlanMode"] {
        let away = Away::in_mode("yolo").await;
        away.ask("p1", tool);
        away.after(QUESTION_WAIT_MS * 9).await;
        assert!(away.answered().is_empty(), "{tool}");
    }
}

#[tokio::test]
async fn the_clock_starts_and_stops_with_unattended() {
    let away = Away::in_mode("default").await;
    away.ask("q1", "AskUserQuestion");
    away.after(QUESTION_WAIT_MS * 9).await;
    assert!(away.answered().is_empty() && away.chat().question_clocks.is_empty());

    let set = |mode| {
        let chats = &away.client.ctx.chat.chat_manager;
        chats.update_chat_config(&away.chat, None, None, Some(mode), None)
    };
    set(ExecutionMode::Yolo).await.unwrap();
    away.after(0).await;
    assert!(away.chat().question_clocks.contains_key("q1"));
    set(ExecutionMode::Default).await.unwrap();
    away.after(QUESTION_WAIT_MS).await;
    assert!(away.answered().is_empty());
}
