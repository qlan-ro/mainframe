//! A proposal or a suggested move marks its chat in the chat list until it is
//! settled, and tells a paired phone once.

use std::time::Duration;

use mainframe_services::attachment::AttachmentStore;
use mainframe_services::files::FileWatcherService;
use mainframe_services::push::PushService;
use tokio::sync::mpsc::{UnboundedReceiver, unbounded_channel};
use wiremock::matchers::method;
use wiremock::{Mock, MockServer, Request, ResponseTemplate};

use super::*;

/// An Expo stand-in, and what it was sent.
struct Expo {
    server: MockServer,
    sent: UnboundedReceiver<Value>,
}

impl Expo {
    async fn start() -> Self {
        let server = MockServer::start().await;
        let (tell, sent) = unbounded_channel();
        let take = move |request: &Request| {
            let mut body: Value = request.body_json().unwrap();
            tell.send(body[0].take()).unwrap();
            ResponseTemplate::new(200).set_body_json(json!({ "data": [] }))
        };
        Mock::given(method("POST"))
            .respond_with(take)
            .mount(&server)
            .await;
        Self { server, sent }
    }

    async fn next(&mut self) -> Value {
        let next = tokio::time::timeout(Duration::from_secs(10), self.sent.recv());
        next.await.expect("no push came").unwrap()
    }
}

/// The bots of a daemon with one paired phone.
async fn with_phone() -> (Bots, Expo) {
    let expo = Expo::start().await;
    let push = PushService::with_url(expo.server.uri());
    push.register_device("phone", "ExponentPushToken[a]");
    let open = || mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:"));
    let dir = tempfile::tempdir().unwrap().keep();
    let ctx = AppCtx::test_builder(crate::Db::spawn(open).unwrap(), dir.clone())
        .services(crate::ctx::Services {
            attachments: Arc::new(AttachmentStore::new(dir)),
            push: Arc::new(push),
            watcher: Arc::new(FileWatcherService::new(|_| {})),
        })
        .build()
        .unwrap();
    let bots = Bots::on(Arc::new(ctx), "waiting", StubAdapter::live("claude")).await;
    (bots, expo)
}

impl Bots {
    pub(super) async fn waits(&self, chat: &str) -> bool {
        let rows = self.client.data("GET /api/chats?recent=100", "").await;
        let mut rows = rows.as_array().unwrap().iter();
        let row = rows.find(|row| row["id"] == chat).unwrap();
        row["decisionWaiting"] == true
    }

    /// An ordinary session in a running turn, and its credential.
    async fn working_session(&self) -> (String, String) {
        let chat = new_chat(&self.project);
        let db = &self.client.ctx.core.db;
        let made = db.call(move |db| {
            let id = db.chats.create(&chat)?.id;
            let working = ChatPatch {
                process_state: Some(Some(ProcessState::Working)),
                ..Default::default()
            };
            db.chats.update(&id, &working)?;
            Ok(id)
        });
        let chat = made.await.unwrap();
        let orchestration = &self.client.ctx.chat.orchestration;
        let token = orchestration.issue_launch(&chat, "sess").await.token;
        (chat, token.expose().to_owned())
    }

    async fn proposed(&self, token: &str, question: &str) -> String {
        let result = self.propose(token, "Finch", question).await;
        let id = result["structuredContent"]["proposalId"].as_str();
        id.unwrap_or_else(|| panic!("{result}")).to_owned()
    }
}

#[tokio::test]
async fn a_chat_waits_until_its_proposals_are_settled() {
    let bots = Bots::start("waiting").await;
    let (atlas, finch) = (bots.coordinator().await, bots.finch().await);
    let (home, token) = bots.working(&atlas).await;
    assert!(!bots.waits(&home).await);

    let first = bots.proposed(&token, "Check the dates").await;
    assert!(bots.waits(&home).await);
    bots.approve_only(&first).await;
    assert!(bots.waits(&home).await, "approved, but never started");
    let mut events = bots.client.ctx.core.broadcast.subscribe();
    let mut told = async |settled: &str| {
        let row = std::iter::from_fn(|| events.try_recv().ok())
            .map(|event| serde_json::to_value(event).unwrap())
            .filter(|event| event["type"] == "chat.updated" && event["chat"]["id"] == home)
            .last();
        let row = row.unwrap_or_else(|| panic!("{settled}: nobody was told"));
        assert!(row["chat"]["decisionWaiting"].is_null(), "{settled}");
        assert!(!bots.waits(&home).await, "{settled}");
    };
    bots.decide(&home, &first, "approve").await;
    told("approved").await;

    let second = bots.proposed(&token, "Check the budget").await;
    bots.decide(&home, &second, "decline").await;
    told("declined").await;

    bots.proposed(&token, "Check the copy").await;
    let remove = format!("DELETE {}/{finch}", bots.base);
    bots.client.data(&remove, "").await;
    told("its bot removed").await;
}

#[tokio::test]
async fn a_new_proposal_and_a_suggested_move_each_push_once() {
    let (bots, mut expo) = with_phone().await;
    let (atlas, _) = (bots.coordinator().await, bots.finch().await);
    let (home, token) = bots.working(&atlas).await;
    bots.proposed(&token, "Check the dates").await;
    let sent = expo.next().await;
    assert_eq!(sent["title"], "Proposal waiting");
    assert_eq!(sent["body"], "Atlas proposes asking Finch");
    assert_eq!(
        sent["data"],
        json!({ "chatId": home, "type": "permission" })
    );

    bots.proposed(&token, "Check the dates").await;
    let (chat, agent) = bots.working_session().await;
    let suggest = json!({ "name": "chat_move_propose", "arguments": { "reason": "Closing" } });
    let result = bots.mcp(&agent, "tools/call", suggest.clone()).await;
    assert_eq!(result["structuredContent"]["status"], "pending", "{result}");
    assert!(bots.waits(&chat).await);
    let sent = expo.next().await;
    assert_eq!(
        sent["title"], "Hand-off suggested",
        "a repeated proposal is not new"
    );
    assert_eq!(sent["data"]["chatId"], json!(chat));

    bots.mcp(&agent, "tools/call", suggest).await;
    bots.proposed(&token, "Check the budget").await;
    let sent = expo.next().await;
    assert_eq!(
        sent["title"], "Proposal waiting",
        "a repeated suggestion is not new"
    );

    bots.know(&home, vec![super::remote::reviewer("r1", "Studio")])
        .await;
    bots.propose(&token, "Reviewer", "Check the total").await;
    assert_eq!(
        expo.next().await["body"],
        "Atlas proposes asking Reviewer on Studio"
    );
}

#[tokio::test]
async fn requests_turned_off_in_the_notification_settings_stay_silent() {
    let (bots, mut expo) = with_phone().await;
    let (atlas, _) = (bots.coordinator().await, bots.finch().await);
    let (home, token) = bots.working(&atlas).await;
    let manager = &bots.client.ctx.chat.chat_manager;
    let mut config = mainframe_types::settings::NotificationConfig::default();
    config.permission.tool_request = false;
    manager.set_notification_config(config);
    bots.proposed(&token, "Check the dates").await;
    assert!(bots.waits(&home).await);

    manager.set_notification_config(Default::default());
    let (chat, agent) = bots.working_session().await;
    let suggest = json!({ "name": "chat_move_propose", "arguments": { "reason": "Closing" } });
    bots.mcp(&agent, "tools/call", suggest).await;
    assert_eq!(expo.next().await["data"]["chatId"], json!(chat));
}
