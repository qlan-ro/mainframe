use std::collections::HashMap;
use std::time::Duration;

use mainframe_runtime::test_support::poll_until;
use mainframe_types::chat::{ChatMessage, MessageContent, MessageContentNode};
use mainframe_types::content::LeafContent;

use super::*;

const WAIT: Duration = Duration::from_secs(2);
const STEP: Duration = Duration::from_millis(10);

pub(super) fn id(reply: (StatusCode, Value)) -> String {
    assert_eq!(reply.0, StatusCode::OK, "{}", reply.1);
    reply.1["data"]["id"].as_str().unwrap().to_owned()
}

impl Worker {
    pub(super) async fn wait_for_sends(&self, count: usize) -> Vec<(String, String)> {
        let enough = async || self.live.sent().len() >= count;
        if poll_until(WAIT, STEP, enough).await.is_err() {
            panic!("expected {count} sends, got {:?}", self.live.sent());
        }
        self.live.sent()
    }

    pub(super) async fn read_until(
        &self,
        ticket: &str,
        id: &str,
        done: impl Fn(&Value) -> bool,
    ) -> Value {
        let route = format!("GET /shared-bot/sessions/{id}");
        let mut last = Value::Null;
        let settled = async || {
            let (status, body) = self.call(Some(ticket), &route, Value::Null).await;
            assert_eq!(status, StatusCode::OK, "{body}");
            last = body["data"].clone();
            done(&last)
        };
        if poll_until(WAIT, STEP, settled).await.is_err() {
            panic!("session {id} never settled");
        }
        last
    }

    /// Each chat's questions, after checking every send carried the team
    /// context ahead of the typed text.
    async fn questions_by_chat(&self, count: usize) -> HashMap<String, Vec<String>> {
        let mut by_chat: HashMap<String, Vec<String>> = HashMap::new();
        for (chat, text) in self.wait_for_sends(count).await {
            for context in [
                "Design landing pages.",
                "Use the Northwind palette.",
                "- Launch buttons are navy.",
                "Skills to use when they help:\n- brand-review\n- copy-edit",
            ] {
                assert!(text.contains(context), "{text}");
            }
            let question = text.rsplit("\n\n").next().unwrap().to_owned();
            by_chat.entry(chat).or_default().push(question);
        }
        by_chat
    }

    /// The listing, which must show only `session`, started by `member`.
    async fn listed_alone(&self, ticket: &str, session: &str, member: &str) -> Value {
        let route = "GET /shared-bot/sessions";
        let (status, listed) = self.call(Some(ticket), route, Value::Null).await;
        assert_eq!(status, StatusCode::OK);
        let [only] = listed["data"].as_array().unwrap().as_slice() else {
            panic!("{listed}")
        };
        assert_eq!(
            (&only["id"], &only["membershipId"], &only["kind"]),
            (&json!(session), &json!(member), &json!("direct"))
        );
        assert_eq!(only["title"], "Shared Designer conversation");
        assert!(only["updatedAt"].is_string());
        assert_eq!(
            (&only["running"], &only["waiting"]),
            (&json!(true), &json!(false))
        );
        listed
    }

    /// The same worker after a restart: nothing in memory, and each chat's
    /// provider transcript holding `transcript`.
    pub(super) async fn restarted(self, transcript: Vec<ChatMessage>) -> Self {
        let db = self.client.ctx.core.db.clone();
        let projects = db.call(|db| db.projects.list()).await.unwrap();
        let directory = tempfile::tempdir().unwrap().keep();
        let ctx = Arc::new(AppCtx::test_builder(db, directory).build().unwrap());
        let adapter = StubAdapter::paged("claude", vec![transcript]);
        ctx.core.adapter_registry.register(adapter);
        Self::serve(ctx, self.live, self.cloud, projects[0].id.clone()).await
    }
}

#[tokio::test]
async fn each_member_keeps_one_direct_thread_and_every_consult_runs_alone() {
    let worker = Worker::start("shared-bot-threads").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    worker.answer("t-b", 200, grant("m-b")).await;
    let direct = id(worker.ask("t-a", "direct", "r1", "Draft a hero").await);
    assert_eq!(
        id(worker.ask("t-a", "direct", "r1", "Draft a hero").await),
        direct
    );
    let [(chat, _)] = worker.wait_for_sends(1).await.try_into().unwrap();
    worker.live.end_turn(&chat, "success");
    assert_eq!(
        id(worker.ask("t-a", "direct", "r2", "Add a footer").await),
        direct
    );
    let consult = id(worker.ask("t-a", "consult", "r3", "Quick check").await);
    let theirs = id(worker.ask("t-b", "direct", "r1", "Pricing page").await);
    assert!(consult != direct && theirs != direct && theirs != consult);
    for (kind, request, question) in [("direct", "r1", "Other"), ("consult", "r1", "Draft a hero")]
    {
        let (status, _) = worker.ask("t-a", kind, request, question).await;
        assert_eq!(status, StatusCode::CONFLICT, "{kind} {question}");
    }
    let asked = worker.questions_by_chat(4).await;
    assert_eq!(asked[&chat], ["Draft a hero", "Add a footer"]);
    let mut others: Vec<&str> = asked
        .iter()
        .filter(|(id, _)| **id != chat)
        .flat_map(|(_, questions)| questions.iter().map(String::as_str))
        .collect();
    others.sort();
    assert_eq!(
        (asked.len(), others),
        (3, vec!["Pricing page", "Quick check"])
    );

    worker
        .client
        .ctx
        .chat
        .chat_manager
        .archive_chat(&chat, false)
        .await;
    let next = id(worker.ask("t-a", "direct", "r4", "Start over").await);
    assert_ne!(next, direct);
    assert_eq!(
        worker.ask("t-a", "direct", "r2", "Add a footer").await.0,
        StatusCode::CONFLICT
    );
}

#[tokio::test]
async fn a_question_to_a_busy_thread_is_refused_and_never_queued() {
    let worker = Worker::start("shared-bot-busy").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    let session = id(worker.ask("t-a", "direct", "r1", "Draft a hero").await);
    let [(chat, _)] = worker.wait_for_sends(1).await.try_into().unwrap();
    let (status, error) = worker.ask("t-a", "direct", "r2", "Add a footer").await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert!(error["error"].as_str().unwrap().contains("still working"));
    let manager = &worker.client.ctx.chat.chat_manager;
    assert!(manager.get_queued_for_chat(&chat).is_empty());
    assert_eq!(
        id(worker.ask("t-a", "direct", "r1", "Draft a hero").await),
        session
    );
    worker.live.end_turn(&chat, "success");
    assert_eq!(
        id(worker.ask("t-a", "direct", "r2", "Add a footer").await),
        session
    );
    let asked = worker.questions_by_chat(2).await;
    assert_eq!(asked[&chat], ["Draft a hero", "Add a footer"]);
}

fn reply() -> Vec<MessageContent> {
    let input = HashMap::from([("file_path".to_owned(), json!("/private/notes.txt"))]);
    vec![
        MessageContent::Leaf(LeafContent::Text {
            text: "Here is a hero.".into(),
            parent_tool_use_id: None,
        }),
        MessageContent::Node(MessageContentNode::ToolUse {
            timing: None,
            command_execution: None,
            id: "tool-1".into(),
            name: "Write".into(),
            input,
            parent_tool_use_id: None,
        }),
    ]
}

#[tokio::test]
async fn every_member_reads_each_conversation_as_text_without_chat_ids_or_tool_input() {
    let worker = Worker::start("shared-bot-reading").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    worker.answer("t-b", 200, grant("m-b")).await;
    let session = id(worker.ask("t-a", "direct", "r1", "Draft a hero").await);
    let [(chat, _)] = worker.wait_for_sends(1).await.try_into().unwrap();
    let listed = worker.listed_alone("t-b", &session, "m-a").await;

    worker.live.sink(&chat).on_message(reply(), None);
    let live = worker
        .read_until("t-b", &session, |data| {
            data["rows"].as_array().unwrap().len() == 3
        })
        .await;
    assert_eq!(live["running"], true);
    assert_eq!(
        live["rows"],
        json!([
            {"role": "user", "text": "Draft a hero", "complete": true},
            {"role": "assistant", "text": "Here is a hero.", "complete": false},
            {"role": "tool", "text": "Write", "complete": false},
        ])
    );
    worker.live.end_turn(&chat, "success");
    let done = worker
        .read_until("t-b", &session, |data| data["running"] == false)
        .await;
    let rows = done["rows"].as_array().unwrap();
    assert!(rows.iter().all(|row| row["complete"] == true), "{done}");
    for hidden in [
        chat.as_str(),
        "/private/notes.txt",
        "Northwind palette",
        "Design landing pages.",
    ] {
        assert!(
            !listed.to_string().contains(hidden) && !done.to_string().contains(hidden),
            "{hidden}"
        );
    }
    let (status, _) = worker
        .call(Some("t-b"), "GET /shared-bot/sessions/missing", Value::Null)
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn a_restarted_worker_still_shows_only_the_question() {
    let worker = Worker::start("shared-bot-restart").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    worker.answer("t-b", 200, grant("m-b")).await;
    let session = id(worker.ask("t-a", "direct", "r1", "Draft a hero").await);
    let [(chat, sent)] = worker.wait_for_sends(1).await.try_into().unwrap();
    worker.live.end_turn(&chat, "success");
    assert!(sent.contains("Design landing pages."), "{sent}");
    let asked = json!({"id":"q","chatId":"native","type":"user","timestamp":"now",
        "content":[{"type":"text","text":sent}]});
    let transcript = vec![serde_json::from_value(asked).unwrap()];

    let restarted = worker.restarted(transcript).await;
    let route = format!("GET /shared-bot/sessions/{session}");
    let (status, body) = restarted.call(Some("t-b"), &route, Value::Null).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(
        body["data"]["rows"],
        json!([{"role": "user", "text": "Draft a hero", "complete": true}])
    );
}

#[tokio::test]
async fn changed_audience_keeps_the_request_unsent() {
    let worker = Worker::start("audience-changed").await;
    let mut granted = grant("m-a");
    granted["data"]["bot"]["audienceRevision"] = json!(2);
    worker.answer("t-a", 200, granted).await;
    let body = json!({"kind":"consult","requestId":"check","question":"Check the logo","audienceRevision":1});
    let (status, _) = worker
        .call(Some("t-a"), "POST /shared-bot/messages", body)
        .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(worker.chat_count().await, 0);
    assert!(worker.live.sent().is_empty());
}

#[tokio::test]
async fn a_question_from_any_session_opens_its_own_chat_and_never_names_that_session() {
    let worker = Worker::start("shared-bot-any-session").await;
    worker.answer("t-a", 200, grant("m-a")).await;
    let mut body = json!({"kind": "consult", "requestId": "r1", "question": "Check the logo", "audienceRevision": 1});
    let ask = |body: &Value| worker.call(Some("t-a"), "POST /shared-bot/messages", body.clone());
    body["homeChatId"] = json!("private-session");
    let (status, _) = ask(&body).await;
    assert!(status.is_client_error(), "{status}");
    assert_eq!(worker.chat_count().await, 0);

    body.as_object_mut().unwrap().remove("homeChatId");
    let session = id(ask(&body).await);
    let asked = worker.questions_by_chat(1).await;
    assert_eq!(asked.into_values().next().unwrap(), ["Check the logo"]);
    let read = worker
        .read_until("t-a", &session, |data| data["rows"][0].is_object())
        .await;
    assert_eq!(read["kind"], "consult");
}
