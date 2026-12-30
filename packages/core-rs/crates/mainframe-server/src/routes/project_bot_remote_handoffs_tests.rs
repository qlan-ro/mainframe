//! A coordinator here proposes to a specialist on another worker. The app's
//! steps are played between two daemons: approve here, ask there, report here.

use mainframe_types::project_bots::RemoteSpecialist;
use mainframe_types::turn_context::TurnContext;

use super::super::turn_context::submission;
use super::*;

pub(super) fn reviewer(id: &str, worker: &str) -> RemoteSpecialist {
    RemoteSpecialist {
        worker_id: format!("id-{worker}"),
        worker_name: worker.into(),
        project_id: "storefront-there".into(),
        bot_id: id.into(),
        name: "Reviewer".into(),
    }
}

impl Bots {
    pub(super) async fn know(&self, home: &str, bots: Vec<RemoteSpecialist>) {
        let home = home.to_owned();
        let db = &self.client.ctx.core.db;
        db.call(move |db| db.project_bots.set_remote_specialists(&home, &bots))
            .await
            .unwrap();
    }

    async fn step(&self, id: &str, step: &str, body: Value) -> (StatusCode, Value) {
        let route = format!("POST {}/handoffs/{id}/{step}", self.base);
        self.client.send(&route, body).await
    }

    /// What the app sends to the bot's worker, from the row the approval returned.
    async fn ask_there(&self, bot: &str, row: &Value) -> String {
        let id = row["id"].as_str().unwrap();
        let from = row["elsewhere"]["homeChatId"].as_str().unwrap();
        let question = row["question"].as_str().unwrap();
        let (status, sent) = self
            .consult(bot, from, &format!("handoff:{id}"), question)
            .await;
        assert_eq!(status, StatusCode::OK, "{sent}");
        sent["data"]["chatId"].as_str().unwrap().to_owned()
    }
}

fn id_of(proposed: &Value) -> String {
    let id = proposed["structuredContent"]["proposalId"].as_str();
    id.unwrap_or_else(|| panic!("{proposed}")).to_owned()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_coordinator_is_told_whom_it_can_ask_elsewhere_until_the_app_says_otherwise() {
    let bots = Bots::start("remote-handoff-told").await;
    let home = bots.home().await;
    let manager = &bots.client.ctx.chat.chat_manager;
    let says = |list| {
        Some(TurnContext {
            remote_specialists: list,
            ..TurnContext::default()
        })
    };
    for (list, told) in [
        (Some(vec![reviewer("r1", "Studio")]), true),
        (None, true),
        (Some(vec![]), false),
    ] {
        let turn = submission("Plan the week", says(list));
        manager.submit_prompt(&home, turn).await.unwrap();
        let sent = bots.sent_to(&home).pop().unwrap();
        assert_eq!(sent.contains("- Reviewer (worker: Studio)"), told, "{sent}");
        bots.live.end_turn(&home, "success");
    }

    let session = bots.session().await;
    let turn = submission("Hi", says(Some(vec![reviewer("r1", "Studio")])));
    manager.submit_prompt(&session, turn).await.unwrap();
    assert_eq!(bots.sent_to(&session), ["Hi"]);
}

#[tokio::test]
async fn two_approvals_and_a_lost_report_start_one_run_on_the_other_worker() {
    let (mac, studio) = tokio::join!(Bots::start("remote-mac"), Bots::start("remote-studio"));
    let (home, token) = mac.working(&mac.coordinator().await).await;
    let (there, from) = (studio.finch().await, studio.home().await);
    mac.know(&home, vec![reviewer(&there, "Studio")]).await;

    let proposed = mac.propose(&token, "reviewer", "Is the total right?").await;
    let again = mac.propose(&token, "Reviewer", "Is the total right?").await;
    let id = id_of(&proposed);
    assert_eq!(id_of(&again), id);
    let elsewhere =
        json!({ "workerId": "id-Studio", "workerName": "Studio", "projectId": "storefront-there" });
    let pending = json!([{ "id": id, "botId": there, "name": "Reviewer",
        "question": "Is the total right?", "status": "pending", "chatId": null, "elsewhere": elsewhere }]);
    assert_eq!(mac.handoffs(&home).await, pending);

    let report = |chat: &str| json!({ "homeChatId": home, "chatId": chat });
    let early = mac.step(&id, "started", report("c")).await.0;
    assert_eq!(early, StatusCode::CONFLICT, "not approved yet");

    let approval = |from: &str, message: &str| json!({ "homeChatId": home, "remoteHomeChatId": from, "messageId": message });
    let (one, two) = tokio::join!(
        mac.step(&id, "approve", approval(&from, "m4")),
        mac.step(&id, "approve", approval(&from, "m4")),
    );
    let (one, two) = (&one.1["data"], &two.1["data"]);
    assert_eq!((&one["status"], one), (&json!("approved"), two));
    let (first, second) =
        tokio::join!(studio.ask_there(&there, one), studio.ask_there(&there, two));
    assert_eq!(first, second);

    assert!(mac.waits(&home).await, "approved, but not reported");

    // The app closed before it could report, and tries again after a restart.
    let (_, retried) = mac
        .step(&id, "approve", approval("another-home", "m9"))
        .await;
    let retried = &retried["data"];
    assert_eq!(
        (&retried["elsewhere"]["homeChatId"], &retried["messageId"]),
        (&json!(from), &json!("m4"))
    );
    assert_eq!(studio.ask_there(&there, retried).await, first);
    for chat in [first.as_str(), "a-later-report"] {
        let (status, row) = mac.step(&id, "started", report(chat)).await;
        assert_eq!(
            (status, &row["data"]["chatId"]),
            (StatusCode::OK, &json!(first))
        );
    }
    assert!(!mac.waits(&home).await);
    assert_eq!(
        (studio.live.sent().len(), mac.live.sent().len()),
        (1, 0),
        "one run, there"
    );
    let route = format!("GET {}/consults?homeChatId={from}", studio.base);
    let listed = studio.client.data(&route, "").await;
    assert_eq!(listed[0]["requestId"], format!("handoff:{id}"));
    let late = mac
        .step(&id, "decline", json!({ "homeChatId": home }))
        .await
        .0;
    assert_eq!(late, StatusCode::CONFLICT);
}

#[tokio::test]
async fn an_approved_question_is_declined_only_once_the_other_worker_was_checked() {
    let mac = Bots::start("remote-decline").await;
    let (home, token) = mac.working(&mac.coordinator().await).await;
    mac.know(&home, vec![reviewer("r1", "Studio")]).await;
    let id = id_of(&mac.propose(&token, "Reviewer", "Q").await);
    let approval = json!({ "homeChatId": home, "remoteHomeChatId": "there" });
    let old_app = json!({ "homeChatId": home });
    let refused = mac.step(&id, "approve", old_app.clone()).await;
    assert_eq!(refused.0, StatusCode::BAD_REQUEST);
    mac.step(&id, "approve", approval.clone()).await;

    let (status, refused) = mac.step(&id, "decline", old_app).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(
        refused["error"],
        "Reviewer on Studio may already have this question."
    );
    let checked = json!({ "homeChatId": home, "neverStarted": true });
    let (_, declined) = mac.step(&id, "decline", checked).await;
    assert_eq!(declined["data"]["status"], "declined");
    let after = mac.step(&id, "approve", approval).await.0;
    assert_eq!(after, StatusCode::CONFLICT);

    // Another window's start crossed the decline: the card has to show the run.
    let report = json!({ "homeChatId": home, "chatId": "ran-anyway" });
    let (_, ran) = mac.step(&id, "started", report).await;
    assert_eq!(
        (&ran["data"]["status"], &ran["data"]["chatId"]),
        (&json!("approved"), &json!("ran-anyway"))
    );
}

#[tokio::test]
async fn proposals_name_one_private_specialist_that_exists() {
    let mac = Bots::start("remote-names").await;
    let (home, token) = mac.working(&mac.coordinator().await).await;
    let finch = mac.finch().await;
    let mut away = reviewer("f2", "Studio");
    away.name = "Finch".into();
    mac.know(
        &home,
        vec![reviewer("r1", "Studio"), reviewer("r2", "Mini"), away],
    )
    .await;
    let propose = async |specialist: &str, worker: Option<&str>| {
        let mut args = json!({ "specialist": specialist, "question": "Q" });
        if let Some(worker) = worker {
            args["worker"] = json!(worker);
        }
        let params = json!({ "name": "handoff_propose", "arguments": args });
        mac.mcp(&token, "tools/call", params).await
    };
    let everyone =
        "Finch, Reviewer (worker: Studio), Reviewer (worker: Mini), Finch (worker: Studio)";
    refused(
        &propose("Shared helper", None).await,
        &format!("Choose one of: {everyone}. The user can ask a shared bot directly"),
    );
    refused(&propose("Reviewer", None).await, "Say which worker");
    refused(&propose("Reviewer", Some("Attic")).await, "on Attic");
    id_of(&propose("reviewer", Some("mini")).await);
    id_of(&propose("Finch", None).await);
    let rows = mac.handoffs(&home).await;
    assert_eq!(
        (&rows[0]["botId"], &rows[1]["botId"]),
        (&json!(finch), &json!("r2"))
    );

    mac.delegate("ask", "manual").await;
    refused(
        &propose("Finch", Some("Studio")).await,
        "Delegation is set to Manual",
    );
    let id = rows[1]["id"].as_str().unwrap();
    let approval = json!({ "homeChatId": home, "remoteHomeChatId": "there" });
    assert_eq!(
        mac.step(id, "approve", approval).await.0,
        StatusCode::CONFLICT
    );
}
