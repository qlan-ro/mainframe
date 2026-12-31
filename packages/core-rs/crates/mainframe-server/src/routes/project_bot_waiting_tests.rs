//! A proposal or a suggested move marks its chat in the chat list until it is
//! settled, and tells a paired phone once.

use super::*;
use crate::routes::expo_test_support::Expo;
use mainframe_types::adapter::SessionResult;

#[path = "assistant_automations_tests.rs"]
mod automations;

/// The bots of a daemon with one paired phone.
async fn with_phone() -> (Bots, Expo) {
    let expo = Expo::start().await;
    let open = || mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:"));
    let dir = tempfile::tempdir().unwrap().keep();
    let ctx = AppCtx::test_builder(crate::Db::spawn(open).unwrap(), dir.clone())
        .services(expo.services(&dir))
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
    let (coordinator, finch) = (bots.coordinator().await, bots.finch().await);
    let (home, token) = bots.working(&coordinator).await;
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
async fn an_approval_that_never_started_is_retried_after_the_chat_moved_on() {
    let bots = Bots::start("waiting-retry").await;
    let (coordinator, finch) = (bots.coordinator().await, bots.finch().await);
    let (home, token) = bots.working(&coordinator).await;
    let id = bots.proposed(&token, "Check the dates").await;
    bots.approve_only(&id).await;
    let (bot, from) = (finch, home.clone());
    let request = mainframe_db::handoff_request_id(&id);
    let reserved = bots.client.ctx.core.db.call(move |db| {
        let asked = mainframe_db::ConsultQuestion {
            home: &from,
            message_id: Some("m4"),
            question: "Check the dates",
            draft: None,
        };
        db.project_bots.reserve_consult(&bot, &request, &asked)
    });
    reserved.await.unwrap();

    let route = format!("POST {}/handoffs/{id}/approve", bots.base);
    let retry = json!({ "homeChatId": home, "messageId": "m9" });
    let started = bots.client.data(&route, retry).await;

    assert_eq!(started["messageId"], "m4", "the answer keeps its place");
    let child = started["chatId"].as_str().unwrap();
    assert_eq!(bots.sent_to(child).len(), 1);
}

#[tokio::test]
async fn a_question_is_announced_once_the_chat_that_asked_lists_it() {
    let bots = Bots::start("waiting-consult").await;
    let (finch, session) = (bots.finch().await, bots.session().await);
    let (_, asked) = bots.consult(&finch, &session, "r1", "Check dates").await;
    let child = &asked["data"]["chatId"];
    let (db, broadcast) = (&bots.client.ctx.core.db, &bots.client.ctx.core.broadcast);
    let unlist = "UPDATE project_bot_consults SET accepted_at = NULL";
    let unlisted = db.call(move |db| Ok(db.connection().execute(unlist, [])?));
    assert_eq!(unlisted.await.unwrap(), 1);

    let mut events = broadcast.subscribe();
    let (_, again) = bots.consult(&finch, &session, "r1", "Check dates").await;
    assert_eq!(&again["data"]["chatId"], child);
    let told = std::iter::from_fn(|| events.try_recv().ok())
        .map(|event| serde_json::to_value(event).unwrap())
        .find(|event| event["type"] == "chat.updated" && event["chat"]["id"] == *child)
        .expect("nobody was told");
    assert_eq!(told["chat"]["askedByChatId"], json!(session));
}

#[tokio::test]
async fn a_new_proposal_and_a_suggested_move_each_push_once() {
    let (bots, mut expo) = with_phone().await;
    let (coordinator, _) = (bots.coordinator().await, bots.finch().await);
    let (home, token) = bots.working(&coordinator).await;
    bots.proposed(&token, "Check the dates").await;
    let sent = expo.next().await;
    assert_eq!(sent["title"], "Proposal waiting");
    assert_eq!(
        sent["body"],
        "mf-route-project-waiting / Coordinator proposes asking Finch"
    );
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
        "mf-route-project-waiting / Coordinator proposes asking Reviewer on Studio"
    );
}

#[tokio::test]
async fn requests_turned_off_in_the_notification_settings_stay_silent() {
    let (bots, mut expo) = with_phone().await;
    let (coordinator, _) = (bots.coordinator().await, bots.finch().await);
    let (home, token) = bots.working(&coordinator).await;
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

#[tokio::test]
async fn a_notice_calls_a_bots_chat_by_its_project_and_name() {
    let (bots, mut expo) = with_phone().await;
    bots.client.ctx.services.push.set_previews("phone", true);
    let assistant = bots.client.data("GET /api/my-work", "").await["bots"][0]["id"].take();
    let route = format!(
        "POST /api/my-work/{}/conversation",
        assistant.as_str().unwrap()
    );
    let assistant = bots.client.data(&route, json!({})).await["id"].take();
    let session = bots.session().await;
    let manager = &bots.client.ctx.chat.chat_manager;
    manager.rename_chat(&session, "Fix the parser").unwrap();
    let finch = bots.finch().await;
    for (chat, called) in [
        (bots.home().await, "mf-route-project-waiting / Coordinator"),
        (bots.open(&finch).await, "mf-route-project-waiting / Finch"),
        (assistant.as_str().unwrap().into(), "Personal assistant"),
        (session, "Fix the parser"),
    ] {
        manager.send_message(&chat, "Go", None, None).await.unwrap();
        let sink = bots.live.sink(&chat);
        let failure = SessionResult {
            cut_off: None,
            total_cost_usd: None,
            usage: None,
            context_tokens: None,
            subtype: Some("error_during_execution".into()),
            result: None,
            is_error: Some(true),
        };
        let told: [(&str, &dyn Fn()); 3] = [
            ("permission", &|| {
                sink.on_permission(super::super::beside::wants_to_run("perm-1"));
            }),
            ("task_complete", &|| bots.live.end_turn(&chat, "success")),
            ("error", &|| sink.on_result(failure.clone())),
        ];
        for (kind, happens) in told {
            happens();
            let sent = expo.next().await;
            assert_eq!(sent["data"]["type"], kind, "{sent}");
            assert_eq!(sent["title"], called, "{sent}");
        }
        assert_eq!(
            manager.session_name(&chat),
            called,
            "the Computer Use panel"
        );
    }
}
