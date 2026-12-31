//! An assistant's automations over `/mcp` and REST: it proposes, the person decides once on the
//! card, and each run's result comes back to the assistant's chat.

use std::pin::pin;
use std::time::Duration;

use mainframe_automations::credentials::FileCredentialStore;
use mainframe_automations::ports::{AgentOutcome, AgentPortError, SystemClock};
use mainframe_automations::testkit::{FakeAgentPort, FakeNotifier};
use mainframe_automations::{AutomationsConfig, AutomationsEngine, AutomationsPorts};
use mainframe_runtime::test_support::poll_until;
use tempfile::TempDir;

use super::*;
use crate::automations_deps::{DaemonEventSink, DbProjectRegistry};
use crate::orchestration_deps::EngineAutomations;

#[path = "assistant_automation_reach_tests.rs"]
mod reach;
#[path = "assistant_automation_reports_tests.rs"]
mod reports;

struct Desk {
    bots: Bots,
    engine: Arc<AutomationsEngine>,
    agent: Arc<FakeAgentPort>,
    /// The coordinator's conversation, in a running turn, and its credential.
    home: String,
    token: String,
    _dir: TempDir,
}

impl Desk {
    /// The daemon keeps assistants and automations in one database, so this one does too.
    async fn start(name: &str) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mainframe.db");
        let open = path.clone();
        let db = crate::Db::spawn(move || mainframe_db::DatabaseManager::open(&open)).unwrap();
        let mut ctx = AppCtx::test_builder(db, dir.path().join("data"))
            .build()
            .unwrap();
        let agent = Arc::new(FakeAgentPort::manual());
        let credentials = FileCredentialStore::load(dir.path().join("credentials.json")).await;
        let ports = AutomationsPorts {
            agent: agent.clone(),
            notifier: Arc::new(FakeNotifier::default()),
            events: Arc::new(DaemonEventSink::new(ctx.core.broadcast.clone())),
            projects: Arc::new(DbProjectRegistry::new(ctx.core.db.clone())),
            files: Arc::new(ctx.core.own_files.clone()),
            clock: Arc::new(SystemClock),
            event_source: None,
            registry: None,
        };
        let config = AutomationsConfig {
            db_path: path,
            credentials: Arc::new(credentials),
        };
        let engine = AutomationsEngine::new(config, ports).await.unwrap();
        ctx.services.automations = Some(engine.clone());
        let automations = EngineAutomations::new(
            engine.clone(),
            ctx.chat.chat_manager.clone(),
            ctx.core.db.clone(),
        );
        ctx.chat
            .orchestration
            .attach_automations(Arc::new(automations));
        let bots = Bots::on(Arc::new(ctx), name, StubAdapter::live("claude")).await;
        let home = bots.home().await;
        let token = working_token(&bots, &home).await;
        Self {
            bots,
            engine,
            agent,
            home,
            token,
            _dir: dir,
        }
    }

    async fn tool(&self, token: &str, name: &str, args: Value) -> Value {
        let params = json!({ "name": name, "arguments": args });
        self.bots.mcp(token, "tools/call", params).await
    }

    /// The proposal's id.
    async fn proposes(&self, args: Value) -> String {
        let result = self.tool(&self.token, "automation_propose", args).await;
        let id = result["structuredContent"]["proposalId"].as_str();
        id.unwrap_or_else(|| panic!("{result}")).to_owned()
    }

    async fn cards(&self) -> Value {
        let route = format!("GET /api/chats/{}/automation-proposals", self.home);
        self.bots.client.data(&route, "").await
    }

    async fn decide(&self, id: &str, decision: &str) -> (StatusCode, Value) {
        self.decide_in(&self.home, id, decision).await
    }

    async fn decide_in(&self, chat: &str, id: &str, decision: &str) -> (StatusCode, Value) {
        let route = format!("POST /api/chats/{chat}/automation-proposals/{id}/{decision}");
        self.bots.client.send(&route, "").await
    }

    /// The automation made by accepting [`monday_check`].
    async fn created(&self) -> String {
        let id = self.proposes(monday_check()).await;
        let (status, card) = self.decide(&id, "accept").await;
        assert_eq!(status, StatusCode::OK, "{card}");
        card["data"]["automationId"].as_str().unwrap().to_owned()
    }

    async fn names(&self) -> Vec<String> {
        let all = self.engine.list().await.unwrap();
        all.into_iter().map(|automation| automation.name).collect()
    }
}

async fn working_token(bots: &Bots, chat: &str) -> String {
    let manager = &bots.client.ctx.chat.chat_manager;
    manager.send_message(chat, "Hi", None, None).await.unwrap();
    let orchestration = &bots.client.ctx.chat.orchestration;
    let token = orchestration.issue_launch(chat, "sess").await.token;
    token.expose().to_owned()
}

async fn eventually(done: impl AsyncFn() -> bool) {
    poll_until(Duration::from_secs(10), Duration::from_millis(5), done)
        .await
        .expect("it never happened");
}

fn monday_check() -> Value {
    json!({
        "action": "create", "name": "Check the open PRs",
        "prompt": "List the open pull requests that wait for a review.",
        "schedule": { "type": "weekly", "days": [1], "at": "09:00" },
    })
}

#[tokio::test]
async fn a_schedule_exists_only_after_one_confirmation() {
    let desk = Desk::start("schedule-create").await;
    let id = desk.proposes(monday_check()).await;
    assert!(desk.names().await.is_empty());
    assert!(desk.bots.waits(&desk.home).await);
    let cards = desk.cards().await;
    let card = &cards[0];
    assert_eq!(
        (&card["id"], &card["status"], &card["changed"]),
        (&json!(id), &json!("pending"), &json!(false))
    );
    assert_eq!(card["project"], "mf-route-project-schedule-create");

    let (status, accepted) = desk.decide(&id, "accept").await;
    assert_eq!(status, StatusCode::OK, "{accepted}");
    assert_eq!(accepted["data"]["status"], "accepted");
    assert_eq!(desk.decide(&id, "accept").await.0, StatusCode::CONFLICT);
    assert!(!desk.bots.waits(&desk.home).await);
    let [made] = desk.engine.list().await.unwrap().try_into().unwrap();
    assert_eq!(made.name, "Check the open PRs");
    assert_eq!(made.project_id.as_deref(), Some(&*desk.bots.project));
    assert!(made.enabled && made.next_run_at.is_some());

    let declined = desk
        .proposes(json!({
            "action": "create", "name": "Other", "prompt": "Look.",
            "schedule": { "type": "daily", "at": "08:00" }
        }))
        .await;
    assert_eq!(desk.decide(&declined, "decline").await.0, StatusCode::OK);
    assert_eq!(
        desk.decide(&declined, "accept").await.0,
        StatusCode::CONFLICT
    );
    assert_eq!(desk.names().await, ["Check the open PRs"]);
}

#[tokio::test]
async fn declining_what_a_crash_left_created_shows_it_as_accepted() {
    let desk = Desk::start("schedule-crash").await;
    desk.created().await;
    let waits = "UPDATE automation_proposals SET status = 'pending', decided_at = NULL";
    desk.write(waits).await;
    let id = desk.cards().await[0]["id"].as_str().unwrap().to_owned();
    let (status, card) = desk.decide(&id, "decline").await;
    assert_eq!(status, StatusCode::OK, "{card}");
    assert_eq!(card["data"]["status"], "accepted");
    assert_eq!(desk.names().await, ["Check the open PRs"]);
}

#[tokio::test]
async fn an_assistant_changes_turns_off_and_deletes_on_confirmation() {
    let desk = Desk::start("schedule-edit").await;
    let id = desk.created().await;
    let at_eight = json!({ "type": "weekdays", "at": "08:00" });
    let change = json!({
        "action": "change", "automationId": id, "schedule": at_eight,
        "prompt": "List the open issues.",
    });
    let change = desk.proposes(change).await;
    let listed = async || {
        let list = desk.tool(&desk.token, "automation_list", json!({})).await;
        let listed = &list["structuredContent"]["automations"][0];
        json!([listed["triggers"][0]["schedule"], listed["prompt"]])
    };
    let question = "List the open pull requests that wait for a review.";
    let weekly = json!({ "type": "weekly", "days": [1], "at": "09:00" });
    assert_eq!(listed().await, json!([weekly, question]));
    desk.decide(&change, "accept").await;
    assert_eq!(listed().await, json!([at_eight, "List the open issues."]));

    let off = json!({ "action": "turn_off", "automationId": id });
    let off = desk.proposes(off).await;
    desk.decide(&off, "accept").await;
    assert!(!desk.engine.get(&id).await.unwrap().unwrap().enabled);

    let gone = json!({ "action": "delete", "automationId": id });
    let gone = desk.proposes(gone).await;
    assert_eq!(desk.names().await.len(), 1);
    assert_eq!(desk.decide(&gone, "accept").await.0, StatusCode::OK);
    assert!(desk.names().await.is_empty());
    let cards = desk.cards().await;
    let shown = cards.as_array().unwrap().iter();
    let shown: Vec<_> = shown.map(|card| card["status"].clone()).collect();
    assert_eq!(shown, ["accepted", "accepted", "accepted", "accepted"]);
}

#[tokio::test]
async fn an_automation_that_changed_since_is_left_alone() {
    let desk = Desk::start("schedule-stale").await;
    let id = desk.created().await;
    let delete = json!({ "action": "delete", "automationId": id });
    let delete = desk.proposes(delete).await;
    // The time it changed at is all that tells, to the millisecond.
    let made = desk.engine.get(&id).await.unwrap().unwrap().updated_at;
    let changed = async || {
        desk.engine
            .set_enabled(&id, false)
            .await
            .unwrap()
            .updated_at
            > made
    };
    eventually(changed).await;

    assert_eq!(desk.cards().await[1]["changed"], true);
    let (status, body) = desk.decide(&delete, "accept").await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");
    assert_eq!(desk.names().await.len(), 1);
    assert_eq!(desk.decide(&delete, "decline").await.0, StatusCode::OK);
}

#[tokio::test]
async fn a_newer_proposal_waits_for_a_decision_that_is_being_carried_out() {
    let desk = Desk::start("schedule-race").await;
    let first = desk.proposes(monday_check()).await;
    let deciding = crate::orchestration_deps::DECIDING.lock().await;
    let mut newer = pin!(desk.proposes(monday_check()));
    let early = tokio::time::timeout(Duration::from_millis(300), &mut newer).await;
    assert!(early.is_err(), "it replaced the one being decided");
    assert_eq!(desk.cards().await[0]["status"], "pending");
    drop(deciding);
    newer.await;
    assert_eq!(desk.decide(&first, "accept").await.0, StatusCode::CONFLICT);
}

#[tokio::test]
async fn a_newer_proposal_replaces_the_one_that_waits_and_only_four_wait() {
    let desk = Desk::start("schedule-waiting").await;
    let first = desk.proposes(monday_check()).await;
    desk.proposes(monday_check()).await;
    assert_eq!(desk.decide(&first, "accept").await.0, StatusCode::CONFLICT);
    let named = |name: &str| {
        let mut args = monday_check();
        args["name"] = json!(name);
        args
    };
    for name in ["Two", "Three", "Four"] {
        desk.proposes(named(name)).await;
    }
    let fifth = named("Five");
    let fifth = desk.tool(&desk.token, "automation_propose", fifth).await;
    refused(&fifth, "already wait");
}
