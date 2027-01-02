//! A removed bot leaves every list and takes no more messages, while its
//! conversations and past answers stay readable. A replaced coordinator
//! leaves the same way and the next one starts afresh.

use mainframe_chat::chat_manager::{PromptRoute, PromptSubmission};
use mainframe_types::content::LeafContent;

use super::*;
use crate::external_mcp::test_support::Refresh;

impl Bots {
    /// Lets the provider read `asked` back once its chat is archived.
    fn save_transcript(&self, asked: &str) {
        let asked = json!({ "id": "q", "chatId": "native", "type": "user", "timestamp": "now",
            "content": [{ "type": "text", "text": asked }] });
        let transcript = vec![vec![serde_json::from_value(asked).unwrap()]];
        let registry = &self.client.ctx.core.adapter_registry;
        registry.register(StubAdapter::paged("claude", transcript));
    }

    async fn history(&self, chat: &str) -> String {
        let route = format!("GET /api/chats/{chat}/messages");
        self.client.data(&route, "").await.to_string()
    }

    async fn refuses(&self, chat: &str, name: &str) {
        let manager = &self.client.ctx.chat.chat_manager;
        for route in [PromptRoute::Hold, PromptRoute::SteerOnly] {
            let submission = PromptSubmission {
                text: "One more".into(),
                content: vec![LeafContent::Text {
                    text: "One more".into(),
                    parent_tool_use_id: None,
                }],
                attachment_ids: None,
                invocation: None,
                route,
                message_id: None,
                turn_context: None,
                read_only: false,
            };
            let Err(error) = manager.submit_prompt(chat, submission).await else {
                panic!("{route:?} reached a removed bot");
            };
            let expected = format!("{name} was removed. You can still read this chat.");
            assert_eq!(
                (error.to_string(), error.never_delivered()),
                (expected, true)
            );
        }
    }

    async fn replace(&self, body: Value) -> (StatusCode, Value) {
        let route = format!("POST {}/coordinator", self.base);
        self.client.send(&route, body).await
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_removed_bots_chats_stay_readable_and_take_no_more_messages() {
    let bots = Bots::start("bot-remove").await;
    let (finch, home) = (bots.finch().await, bots.home().await);
    let direct = bots.open(&finch).await;
    let manager = &bots.client.ctx.chat.chat_manager;
    manager
        .send_message(&direct, "First question", None, None)
        .await
        .unwrap();
    let (_, asked) = bots.consult(&finch, &home, "r1", "Check dates").await;
    let consult = asked["data"]["chatId"].as_str().unwrap().to_owned();
    let sent = bots.live.sent().len();

    let remove = format!("DELETE {}/{finch}", bots.base);
    let removed = bots.client.data(&remove, "").await;
    assert!(removed["removedAt"].is_string(), "{removed}");
    assert_eq!(bots.client.data(&remove, "").await, removed);

    let directory = bots.directory().await;
    assert_eq!(directory["bots"].as_array().unwrap().len(), 1);
    assert_eq!(directory["removed"], json!([removed]));
    assert!(bots.history(&direct).await.contains("First question"));
    assert!(bots.history(&consult).await.contains("Check dates"));
    let list = format!("GET {}/consults?homeChatId={home}", bots.base);
    let consults = bots.client.data(&list, "").await;
    assert_eq!(consults[0]["chatId"], json!(consult));

    bots.refuses(&direct, "Finch").await;
    bots.refuses(&consult, "Finch").await;
    let gone = "Finch was removed. You can still read its chats.";
    let ask = json!({ "homeChatId": home, "requestId": "r2", "question": "Again?" });
    bots.client
        .assert_refused(
            409,
            &format!(
                "POST {base}/{finch}/conversation | | {gone}
                 POST {base}/{finch}/consult | {ask} | {gone}",
                base = bots.base
            ),
        )
        .await;
    assert_eq!(bots.live.sent().len(), sent);
    assert_ne!(bots.finch().await, finch, "the name is free again");
}

#[tokio::test]
async fn a_coordinator_is_replaced_and_never_removed() {
    let bots = Bots::start("bot-remove-coordinator").await;
    let coordinator = bots.coordinator().await;
    let error = "A project needs a coordinator. Replace it instead.";
    bots.client
        .assert_refused(
            400,
            &format!("DELETE {}/{coordinator} | | {error}", bots.base),
        )
        .await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_new_coordinator_starts_afresh_under_the_same_project_instructions() {
    let bots = Bots::start("bot-replace").await;
    let (coordinator, home) = (bots.coordinator().await, bots.home().await);
    let rules = json!({ "revision": 0, "projectInstructions": "Use British English.", "myInstructions": "Be brief." });
    let route = format!("PUT {}/instructions", bots.base);
    bots.client.data(&route, rules).await;
    let delegation = format!("PUT {}/delegation", bots.base);
    let manual = json!({ "previous": "ask", "next": "manual" });
    bots.client.data(&delegation, manual).await;
    let body = json!({ "previousId": coordinator, "name": " Scout ", "cloudRevision": 1 });
    refuse_during_turn(&bots, &coordinator, &home, &body).await;
    let (status, replaced) = bots.replace(body.clone()).await;
    assert_eq!(status, StatusCode::OK, "{replaced}");
    let scout = &replaced["data"];
    assert_eq!(
        (&scout["name"], &scout["delegation"], &scout["memory"]),
        (&json!("Scout"), &json!("manual"), &json!(""))
    );
    let next = scout["chatId"].as_str().unwrap().to_owned();
    assert_ne!(next, home);
    assert_eq!(bots.replace(body).await.1["data"], *scout, "a retry");

    let old = bots
        .client
        .data(&format!("GET /api/chats/{home}"), "")
        .await;
    assert_eq!(old["status"], "archived");
    bots.refuses(&home, "Coordinator").await;
    let manager = &bots.client.ctx.chat.chat_manager;
    manager
        .send_message(&next, "New plan", None, None)
        .await
        .unwrap();
    let [sent] = bots.sent_to(&next).try_into().unwrap();
    for part in ["bot=\"Scout\"", "Use British English.", "Be brief."] {
        assert!(sent.contains(part), "{part}: {sent}");
    }
    let directory = bots.directory().await;
    assert_eq!(directory["coordinatorRevision"], 1);
    assert_eq!(directory["bots"].as_array().unwrap().len(), 1);
    assert_eq!(directory["removed"][0]["id"], json!(coordinator));

    bots.save_transcript(&bots.sent_to(&home)[0]);
    let history = bots.history(&home).await;
    assert!(history.contains("Old plan"), "{history}");
}

#[tokio::test]
async fn a_replacement_applies_each_cloud_revision_once_and_refuses_a_stale_one() {
    let bots = Bots::start("bot-replace-revision").await;
    let coordinator = bots.coordinator().await;
    let body = |previous: &str, name: &str, revision: i64| json!({ "previousId": previous, "name": name, "cloudRevision": revision });
    let unnamed = "This project already has a new coordinator. Reload the project and try again.";
    let route = format!("POST {}/coordinator", bots.base);
    let early = body("someone-before", "Nova", 1);
    bots.client
        .assert_refused(409, &format!("{route} | {early} | {unnamed}"))
        .await;
    let first = bots.replace(body(&coordinator, "Scout", 1)).await.1["data"].take();
    let scout = first["id"].as_str().unwrap();
    let applied = bots.replace(body(scout, "Scout", 1)).await.1["data"].take();
    assert_eq!(applied, first);
    let same_name = bots.replace(body(scout, "Scout", 2)).await.1["data"].take();
    assert_ne!(same_name["id"], first["id"]);
    assert_ne!(same_name["chatId"], first["chatId"]);

    let stale = "Scout is already this project's coordinator. Reload the project and try again.";
    let nameless = "A coordinator needs a name of 1 to 200 characters";
    let late = body(&coordinator, "Nova", 3);
    bots.client
        .assert_refused(409, &format!("{route} | {late} | {stale}"))
        .await;
    let blank = body(same_name["id"].as_str().unwrap(), " ", 3);
    bots.client
        .assert_refused(400, &format!("{route} | {blank} | {nameless}"))
        .await;
    assert_eq!(bots.directory().await["coordinatorRevision"], 2);
}

#[tokio::test]
async fn a_bot_without_a_provider_answers_on_the_first_installed_one() {
    let bots = Bots::with_adapter("bot-installed", StubAdapter::live("codex")).await;
    let registry = &bots.client.ctx.core.adapter_registry;
    registry.configure_refresh(Arc::new(Refresh));
    registry.seed_static_snapshots();
    registry.allow_refresh();
    registry.refresh_all().await;
    let chat = format!("GET /api/chats/{}", bots.home().await);
    assert_eq!(bots.client.data(&chat, "").await["adapterId"], "codex");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn replacing_a_coordinator_leaves_a_pending_permission_answerable() {
    let bots = Bots::start("bot-replace-waiting").await;
    let (coordinator, home) = (bots.coordinator().await, bots.home().await);
    let manager = &bots.client.ctx.chat.chat_manager;
    manager
        .send_message(&home, "Plan", None, None)
        .await
        .unwrap();
    bots.live.end_turn(&home, "success");
    bots.live
        .sink(&home)
        .on_permission(beside::wants_to_run("perm-1"));
    let body = json!({ "previousId": coordinator, "name": "Scout" });
    assert_eq!(bots.replace(body).await.0, StatusCode::CONFLICT);
    assert_eq!(bots.home().await, home);
    let answer = serde_json::from_value(json!({
        "requestId": "perm-1", "toolUseId": "", "behavior": "allow"
    }));
    manager
        .respond_to_permission(&home, answer.unwrap())
        .await
        .unwrap();
}

async fn refuse_during_turn(bots: &Bots, coordinator: &str, home: &str, body: &Value) {
    let manager = &bots.client.ctx.chat.chat_manager;
    manager
        .send_message(home, "Old plan", None, None)
        .await
        .unwrap();

    assert_eq!(bots.replace(body.clone()).await.0, StatusCode::CONFLICT);
    assert!(bots.live.turn_running(home));
    assert_eq!(bots.directory().await["coordinatorRevision"], 0);
    assert_eq!(bots.coordinator().await, coordinator);
    assert_eq!(bots.home().await, home);
    bots.live.end_turn(home, "success");
}
