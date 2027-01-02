use std::time::Duration;

use axum::http::StatusCode;
use serde_json::{Value, json};

use super::{BOTS, Setup, create, setup};
use crate::support::{Client, Harness, NORTHWIND, person, team};
use crate::workers::{WORKERS, grant};

const CHECK: &str = "/v1/bot-access/check";
const WORKER_CHECK: &str = "/v1/worker-access/check";

fn access(bot: &str) -> String {
    format!("{BOTS}/{bot}/access")
}

async fn issue(member: &Client, s: &Setup, bot: &str) -> Value {
    let reply = member.post(&access(bot), json!({})).await;
    assert_eq!(reply.data().as_object().unwrap().len(), 3);
    assert_eq!(reply.str("botId"), bot);
    json!({"projectId":"northwind", "workerId":s.worker, "botId":bot, "ticket":reply.str("ticket")})
}

async fn active(callback: &Client, input: &Value) -> bool {
    let reply = callback.post(CHECK, input.clone()).await;
    let active = reply.data()["active"].as_bool().unwrap();
    if !active {
        assert_eq!(reply.body, json!({"data":{"active":false}}));
    }
    active
}

#[tokio::test]
async fn a_grantee_gets_only_the_bot_snapshot_and_project_knowledge() {
    let h = Harness::new();
    let t = team(&h).await;
    let s = setup(&t).await;
    let bot = create(&t.james, &s).await.str("id");
    let olivia = &t.olivia_membership;
    t.olivia
        .post(&access(&bot), json!({}))
        .await
        .fails(StatusCode::NOT_FOUND, "bot_not_found");
    let worker = grant(&t.james, &s.worker, olivia, 1, true).await;
    t.james
        .put(
            &format!("{NORTHWIND}/knowledge/instructions"),
            json!({"revision":0, "instructions":"Use the brand palette."}),
        )
        .await
        .data();
    t.olivia
        .post(
            &format!("{NORTHWIND}/knowledge/entries"),
            json!({"text":"Navy buttons.", "requestId":"k"}),
        )
        .await
        .data();
    let input = issue(&t.olivia, &s, &bot).await;
    let reply = h.anonymous().post(CHECK, input.clone()).await;
    let sandbox = reply.data()["bot"]["sandboxId"].clone();
    assert!(sandbox.is_string());
    let workspaces = [
        worker.data()["workspaceId"].clone(),
        t.olivia.list(WORKERS).await[0]["workspaceId"].clone(),
    ];
    assert!(!workspaces.contains(&sandbox));
    let receipt = reply.str("receipt");
    assert_eq!(
        reply.body,
        json!({"data":{"active":true, "membershipId":olivia,
            "projectOwner":false, "receipt":receipt,
            "bot":{"id":bot, "projectId":"northwind", "workerId":s.worker, "sandboxId":sandbox, "audienceRevision":2,
                "name":"Shared Designer", "instructions":"Review contrast.",
                "adapterId":"claude", "model":"sonnet", "skills":["accessibility"], "removed":false},
            "projectInstructions":"Use the brand palette.", "projectKnowledge":["Navy buttons."]}})
    );
    for field in ["projectId", "workerId", "botId", "ticket"] {
        let mut wrong = input.clone();
        wrong[field] = json!("other");
        assert!(!active(&h.anonymous(), &wrong).await, "{field}");
    }
}

#[tokio::test]
async fn private_worker_and_shared_bot_tickets_never_verify_as_each_other() {
    let h = Harness::new();
    let t = team(&h).await;
    let s = setup(&t).await;
    let bot = create(&t.james, &s).await.str("id");
    let callback = h.anonymous();
    let private = t
        .james
        .post(&format!("{WORKERS}/{}/access", s.worker), json!({}))
        .await;
    let shared = issue(&t.james, &s, &bot).await;
    let mut swapped = shared.clone();
    swapped["ticket"] = json!(private.str("ticket"));
    assert!(!active(&callback, &swapped).await);
    let reverse = json!({"projectId":"northwind", "workerId":s.worker,
        "workspaceId":private.str("workspaceId"), "ticket":shared["ticket"]});
    let reply = callback.post(WORKER_CHECK, reverse).await;
    assert_eq!(reply.body, json!({"data":{"active":false}}));
    assert!(active(&callback, &shared).await);
}

#[tokio::test]
async fn revocation_and_removal_end_tickets_and_regrant_needs_a_fresh_one() {
    let h = Harness::new();
    let t = team(&h).await;
    let s = setup(&t).await;
    let bot = create(&t.james, &s).await.str("id");
    let callback = h.anonymous();
    let olivia = &t.olivia_membership;
    grant(&t.james, &s.worker, olivia, 1, true).await.data();
    let owner = issue(&t.james, &s, &bot).await;
    let old = issue(&t.olivia, &s, &bot).await;
    assert!(active(&callback, &old).await);
    grant(&t.james, &s.worker, olivia, 2, false).await.data();
    assert!(!active(&callback, &old).await);
    grant(&t.james, &s.worker, olivia, 3, true).await.data();
    assert!(!active(&callback, &old).await);
    assert!(active(&callback, &owner).await);
    let fresh = issue(&t.olivia, &s, &bot).await;
    assert!(active(&callback, &fresh).await);
    t.james
        .delete(&format!("{NORTHWIND}/members/{olivia}"))
        .await
        .data();
    assert!(!active(&callback, &fresh).await);
    t.james
        .post(
            &format!("{WORKERS}/{}/retire", s.worker),
            json!({"revision":5,"requestId":"end"}),
        )
        .await
        .data();
    assert!(!active(&callback, &owner).await);
}

#[tokio::test]
async fn a_former_owner_outside_the_audience_needs_a_new_ticket_once_they_own_the_project_again() {
    let h = Harness::new();
    let t = team(&h).await;
    let s = setup(&t).await;
    let bot = create(&t.james, &s).await.str("id");
    let (james, olivia) = (&t.james_membership, &t.olivia_membership);
    grant(&t.james, &s.worker, olivia, 1, true).await.data();
    let edit = json!({"revision":1, "name":"Designer", "instructions":"", "model":null,
        "audience":"selected", "membershipIds":[olivia]});
    t.james.put(&format!("{BOTS}/{bot}"), edit).await.data();
    let callback = h.anonymous();
    let old = issue(&t.james, &s, &bot).await;
    let kept = issue(&t.olivia, &s, &bot).await;
    let transfer = format!("{NORTHWIND}/transfer");
    let to = |member: &str| json!({ "membershipId": member });
    t.james.post(&transfer, to(olivia)).await.data();
    assert!(!active(&callback, &old).await);
    t.olivia.post(&transfer, to(james)).await.data();
    assert!(!active(&callback, &old).await, "the ticket came back");
    assert!(active(&callback, &kept).await);
    assert!(active(&callback, &issue(&t.james, &s, &bot).await).await);
}

#[tokio::test]
async fn only_the_holder_releases_a_ticket() {
    let h = Harness::new();
    let t = team(&h).await;
    let s = setup(&t).await;
    let bot = create(&t.james, &s).await.str("id");
    grant(&t.james, &s.worker, &t.olivia_membership, 1, true)
        .await
        .data();
    let callback = h.anonymous();
    let first = issue(&t.james, &s, &bot).await;
    let second = issue(&t.james, &s, &bot).await;
    let path = format!("{}/release", access(&bot));
    let release = json!({"ticket":first["ticket"]});
    t.olivia.post(&path, release.clone()).await.data();
    assert!(active(&callback, &first).await);
    assert_eq!(t.james.post(&path, release).await.data(), &Value::Null);
    assert!(!active(&callback, &first).await);
    assert!(active(&callback, &second).await);
}

#[tokio::test(start_paused = true)]
async fn tickets_expire_after_five_minutes_and_are_capped_per_bot() {
    let h = Harness::new();
    let t = team(&h).await;
    let s = setup(&t).await;
    let bot = create(&t.james, &s).await.str("id");
    let first = issue(&t.james, &s, &bot).await;
    for _ in 1..32 {
        issue(&t.james, &s, &bot).await;
    }
    t.james
        .post(&access(&bot), json!({}))
        .await
        .fails(StatusCode::TOO_MANY_REQUESTS, "ticket_limit");
    tokio::time::advance(Duration::from_secs(299)).await;
    assert!(active(&h.anonymous(), &first).await);
    tokio::time::advance(Duration::from_secs(1)).await;
    assert!(!active(&h.anonymous(), &first).await);
    issue(&t.james, &s, &bot).await;
}

/// James on one device. Tickets remember the sign-in session they were issued to.
async fn signed_in(h: &Harness) -> Client {
    h.store.sign_in(person("James")).await.unwrap();
    let db = rusqlite::Connection::open(h.db_path()).unwrap();
    let newest = "SELECT id FROM sessions ORDER BY rowid DESC LIMIT 1";
    let session = db.query_row(newest, [], |row| row.get(0)).unwrap();
    h.client(&mainframe_cloud::VerifiedMember {
        session_id: Some(session),
        ..person("James")
    })
}

#[tokio::test]
async fn at_the_limit_an_app_replaces_its_own_older_tickets_for_the_bot_and_no_others() {
    let h = Harness::new();
    let t = team(&h).await;
    let s = setup(&t).await;
    let bot = create(&t.james, &s).await.str("id");
    let mut body = super::new_bot(&s, "other");
    body["name"] = json!("Other");
    let other = t.james.post(BOTS, body).await.str("id");
    let (desktop, phone) = (signed_in(&h).await, signed_in(&h).await);
    let callback = h.anonymous();
    let on_phone = issue(&phone, &s, &bot).await;
    let elsewhere = issue(&desktop, &s, &other).await;
    let before_restart = issue(&desktop, &s, &bot).await;
    for _ in 0..30 {
        issue(&desktop, &s, &bot).await;
    }
    assert!(active(&callback, &before_restart).await);
    let after_restart = issue(&desktop, &s, &bot).await;
    assert!(!active(&callback, &before_restart).await);
    for kept in [&on_phone, &elsewhere, &after_restart] {
        assert!(active(&callback, kept).await);
    }
}

#[tokio::test]
async fn one_account_can_hold_a_ticket_for_each_of_very_many_bots() {
    let h = Harness::new();
    let t = team(&h).await;
    let s = setup(&t).await;
    let james = signed_in(&h).await;
    for n in 0..100 {
        let mut body = super::new_bot(&s, &format!("many-{n}"));
        body["name"] = json!(format!("Bot {n}"));
        let bot = t.james.post(BOTS, body).await.str("id");
        issue(&james, &s, &bot).await;
        issue(&james, &s, &bot).await;
    }
}
