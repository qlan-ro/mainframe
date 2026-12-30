//! Private project bots over REST, on the live stub provider: nothing runs
//! until a send or a consult, each bot keeps one conversation, and every turn
//! reads its instructions while the transcript keeps the typed text.

use std::sync::Arc;

use reqwest::StatusCode;
use serde_json::{Value, json};

use crate::chat_test_support::{LiveStub, StubAdapter};
use crate::ctx::AppCtx;
use crate::routes::route_test_support::{RouteClient, create_chat, create_project, new_chat};

struct Bots {
    client: RouteClient,
    live: Arc<LiveStub>,
    base: String,
    project: String,
}

impl Bots {
    async fn start(name: &str) -> Self {
        Self::with_adapter(name, StubAdapter::live("claude")).await
    }

    async fn with_adapter(name: &str, adapter: Arc<StubAdapter>) -> Self {
        Self::on(AppCtx::test_ctx(), name, adapter).await
    }

    async fn on(ctx: Arc<AppCtx>, name: &str, adapter: Arc<StubAdapter>) -> Self {
        let client = RouteClient::start(ctx).await;
        let live = adapter.live.clone().unwrap();
        client.ctx.core.adapter_registry.register(adapter);
        let project = create_project(&client.ctx, name).await;
        let base = format!("/api/projects/{}/bots", project.id);
        Self {
            client,
            live,
            base,
            project: project.id,
        }
    }

    async fn directory(&self) -> Value {
        self.client.data(&format!("GET {}", self.base), "").await
    }

    async fn finch(&self) -> String {
        let body =
            json!({ "name": "Finch", "instructions": "Review designs.", "adapterId": "claude" });
        let bot = self.client.data(&format!("POST {}", self.base), body).await;
        bot["id"].as_str().unwrap().to_owned()
    }

    async fn open(&self, bot: &str) -> String {
        let route = format!("POST {}/{bot}/conversation", self.base);
        let chat = self.client.data(&route, "").await;
        chat["id"].as_str().unwrap().to_owned()
    }

    async fn home(&self) -> String {
        self.open(self.directory().await["bots"][0]["id"].as_str().unwrap())
            .await
    }

    /// An ordinary session of the project, no bot's conversation.
    async fn session(&self) -> String {
        create_chat(&self.client.ctx, new_chat(&self.project))
            .await
            .id
    }

    async fn consult(
        &self,
        bot: &str,
        home: &str,
        request: &str,
        question: &str,
    ) -> (StatusCode, Value) {
        let route = format!("POST {}/{bot}/consult", self.base);
        let body = json!({ "homeChatId": home, "requestId": request, "question": question });
        self.client.send(&route, body).await
    }

    async fn chat_count(&self) -> i64 {
        let sql = "SELECT COUNT(*) FROM chats";
        let count = self
            .client
            .ctx
            .core
            .db
            .call(move |db| Ok(db.connection().query_row(sql, [], |row| row.get(0))?));
        count.await.unwrap()
    }

    fn sent_to(&self, chat: &str) -> Vec<String> {
        let sent = self.live.sent().into_iter();
        sent.filter(|(id, _)| id == chat)
            .map(|(_, text)| text)
            .collect()
    }
}

#[tokio::test]
async fn the_directory_lists_atlas_and_starts_nothing() {
    let bots = Bots::start("bots-directory").await;
    let directory = bots.directory().await;
    assert_eq!(bots.directory().await, directory);
    assert_eq!(directory["revision"], 0);
    let [atlas] = directory["bots"].as_array().unwrap().as_slice() else {
        panic!("{directory}")
    };
    assert_eq!(
        (
            &atlas["name"],
            &atlas["coordinator"],
            &atlas["chatId"],
            &atlas["shared"]
        ),
        (&json!("Atlas"), &json!(true), &Value::Null, &json!(false))
    );
    assert_eq!((bots.chat_count().await, bots.live.sent().len()), (0, 0));
    bots.client
        .assert_refused(
            404,
            "GET /api/projects/missing/bots | | Project not found
             POST /api/projects/missing/bots/x/conversation | | Project not found",
        )
        .await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn concurrent_opens_share_one_conversation_whose_turns_read_the_instructions() {
    let bots = Bots::start("bots-conversation").await;
    let finch = bots.finch().await;
    let route = format!("PUT {}/instructions", bots.base);
    let body = json!({ "revision": 0, "projectInstructions": "Use British English.", "myInstructions": "Be brief." });
    assert_eq!(bots.client.data(&route, &body).await["revision"], 1);
    assert_eq!(
        bots.client.send(&route, &body).await.0,
        StatusCode::CONFLICT
    );

    let open = || bots.open(&finch);
    let (a, b, c, d) = tokio::join!(open(), open(), open(), open());
    let opened = [a, b, c, d];
    assert!(opened.iter().all(|id| *id == opened[0]), "{opened:?}");
    let chat = opened[0].clone();
    assert_eq!((bots.chat_count().await, bots.sent_to(&chat).len()), (1, 0));
    let listed = bots.directory().await;
    assert_eq!(listed["bots"][1]["chatId"], json!(chat));

    let manager = &bots.client.ctx.chat.chat_manager;
    manager
        .send_message(&chat, "Hello Finch", None, None)
        .await
        .unwrap();
    let [sent] = bots.sent_to(&chat).try_into().unwrap();
    assert!(
        sent.starts_with("<mainframe-bot-instructions bot=\"Finch\">"),
        "{sent}"
    );
    assert!(
        sent.contains("Project instructions:\nUse British English."),
        "{sent}"
    );
    assert!(
        sent.contains("Bot instructions:\nReview designs."),
        "{sent}"
    );
    assert!(!sent.contains("Be brief."), "{sent}");
    assert!(
        sent.ends_with("</mainframe-bot-instructions>\n\nHello Finch"),
        "{sent}"
    );
    let shown = serde_json::to_string(&*manager.get_messages(&chat).await).unwrap();
    assert!(
        shown.contains("Hello Finch") && !shown.contains("British"),
        "{shown}"
    );

    let atlas = listed["bots"][0]["id"].as_str().unwrap().to_owned();
    let home = bots.open(&atlas).await;
    manager
        .send_message(&home, "Plan the week", None, None)
        .await
        .unwrap();
    let [sent] = bots.sent_to(&home).try_into().unwrap();
    assert!(sent.contains("My instructions:\nBe brief."), "{sent}");
}

#[tokio::test]
async fn an_archived_conversation_is_replaced_on_the_next_open() {
    let bots = Bots::start("bots-archived").await;
    let finch = bots.finch().await;
    let first = bots.open(&finch).await;
    bots.client
        .ctx
        .chat
        .chat_manager
        .archive_chat(&first, false)
        .await;

    let second = bots.open(&finch).await;
    assert_ne!(second, first);
    assert_eq!(bots.open(&finch).await, second);
    assert_eq!(bots.directory().await["bots"][1]["chatId"], json!(second));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn a_consult_runs_once_per_request_in_its_own_chat() {
    let bots = Bots::start("bots-consult").await;
    let finch = bots.finch().await;

    let home = bots.home().await;
    let ask = || bots.consult(&finch, &home, "r1", "Is the grid right?");
    let (a, b, c) = tokio::join!(ask(), ask(), ask());
    let asked = [a, b, c];
    let chat = asked[0].1["data"]["chatId"].as_str().unwrap().to_owned();
    for (status, body) in &asked {
        assert_eq!(
            (*status, &body["data"]["chatId"]),
            (StatusCode::OK, &json!(chat))
        );
    }
    let [sent] = bots.sent_to(&chat).try_into().unwrap();
    assert!(
        sent.contains("Bot instructions:\nReview designs."),
        "{sent}"
    );
    assert!(sent.ends_with("\n\nIs the grid right?"), "{sent}");

    assert_eq!(ask().await.0, StatusCode::OK);
    assert_eq!(bots.sent_to(&chat).len(), 1);
    assert_eq!(bots.directory().await["bots"][1]["chatId"], Value::Null);

    let atlas = bots.directory().await["bots"][0]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let consult = format!("POST {}/{finch}/consult", bots.base);
    let atlas_consult = format!("POST {}/{atlas}/consult", bots.base);
    bots.client
        .assert_refused(
            409,
            &format!(
                "{consult} | {{\"homeChatId\":\"{home}\",\"requestId\":\"r1\",\"question\":\"Other?\"}} | This requestId was already used for a different consult"
            ),
        )
        .await;
    bots.client
        .assert_refused(
            400,
            &format!(
                "{atlas_consult} | {{\"homeChatId\":\"{home}\",\"requestId\":\"r2\",\"question\":\"Q?\"}} | Only a specialist can be consulted
                 {consult} | {{\"homeChatId\":\"{home}\",\"requestId\":\"r2\",\"question\":\" \"}} | A consult needs a question"
            ),
        )
        .await;
}

#[tokio::test]
async fn my_work_uses_a_private_scratch_conversation_and_rejects_project_bot_ids() {
    let bots = Bots::start("my-work").await;
    let directory = bots.client.data("GET /api/my-work", "").await;
    let assistant = &directory["bots"][0];
    assert_eq!(assistant["name"], "Personal assistant");
    assert_eq!(bots.chat_count().await, 0);
    let id = assistant["id"].as_str().unwrap();
    let route = format!("POST /api/my-work/{id}/conversation");
    let chat = bots.client.data(&route, json!({})).await;
    assert_eq!(chat["noProject"], true);
    assert_eq!(bots.client.data(&route, json!({})).await["id"], chat["id"]);
    let finch = bots.finch().await;
    let other = format!("POST /api/my-work/{finch}/conversation");
    assert_eq!(
        bots.client.send(&other, json!({})).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!((bots.chat_count().await, bots.live.sent().len()), (1, 0));
}

#[path = "project_bot_beside_tests.rs"]
mod beside;
#[path = "project_bot_consults_tests.rs"]
mod consults;
#[path = "project_bot_edits_tests.rs"]
mod edits;
#[path = "assistant_handoffs_tests.rs"]
mod handoffs;
#[path = "project_bot_lifecycle_tests.rs"]
mod lifecycle;
#[path = "project_bots_personal_tests.rs"]
mod personal;
#[path = "project_bot_handoffs_tests.rs"]
mod proposals;
#[path = "project_bot_skills_tests.rs"]
mod skills;
#[path = "project_bots_turn_context_tests.rs"]
mod turn_context;
