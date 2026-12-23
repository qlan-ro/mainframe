use mainframe_cloud::{CloudStore, HandoffOffer, HandoffStatus, NewHandoffOffer};
use rusqlite::{Connection, params};
use serde_json::json;

fn offer(db: &Connection, id: &str, source: &str, recipient: &str) -> rusqlite::Result<usize> {
    db.execute(
        "INSERT INTO handoff_offers
         (id, project_id, owner_id, recipient_id, request_id, source_id, title, created_at)
         VALUES (?1, 'studio', 'owner', ?2, ?1, ?3, 'Fix sign-in', 't')",
        params![id, recipient, source],
    )
}

#[test]
fn a_version_nine_project_gains_one_open_offer_per_chat() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cloud.db");
    let db = Connection::open(&path).unwrap();
    for schema in [
        include_str!("../src/schema.sql"),
        include_str!("../src/artifacts/schema.sql"),
        include_str!("../src/templates/schema.sql"),
        include_str!("../src/shares/schema.sql"),
        include_str!("../src/knowledge.sql"),
        include_str!("../src/workers/schema.sql"),
        include_str!("../src/bots/schema.sql"),
        "INSERT INTO users VALUES ('u1','s1','a@example.test','A','t'),('u2','s2','b@example.test','B','t');
         INSERT INTO projects VALUES ('studio','Studio','t');
         INSERT INTO memberships VALUES ('owner','studio','u1','owner','t',NULL),('member','studio','u2','member','t',NULL);
         CREATE TABLE branch_sources (share_id TEXT PRIMARY KEY, ticket_hash BLOB UNIQUE NOT NULL);
         ALTER TABLE project_workers ADD COLUMN project_wide INTEGER NOT NULL DEFAULT 0; PRAGMA user_version=9;",
    ] {
        db.execute_batch(schema).unwrap();
    }
    drop(CloudStore::open(&path).unwrap());

    db.pragma_update(None, "foreign_keys", true).unwrap();
    offer(&db, "first", "chat", "member").unwrap();
    assert!(offer(&db, "again", "chat", "member").is_err());
    assert!(offer(&db, "self", "other", "owner").is_err());
    db.execute(
        "UPDATE handoff_offers SET status = 'accepted' WHERE id = 'first'",
        [],
    )
    .unwrap();
    assert!(offer(&db, "again", "chat", "member").is_err());
    let decline = "UPDATE handoff_offers SET status = 'declined' WHERE id = 'first'";
    db.execute(decline, []).unwrap();
    offer(&db, "again", "chat", "member").unwrap();
    db.execute("DELETE FROM projects", []).unwrap();
    let left: i64 = db
        .query_row("SELECT count(*) FROM handoff_offers", [], |row| row.get(0))
        .unwrap();
    assert_eq!(left, 0);
}

#[test]
fn offers_use_the_field_names_the_clients_read() {
    let offer = HandoffOffer {
        id: "offer".into(),
        project_id: "studio".into(),
        owner_id: "owner".into(),
        recipient_id: "member".into(),
        source_id: "source".into(),
        title: "Fix sign-in".into(),
        status: HandoffStatus::Pending,
        created_at: "t".into(),
        expires_at: "later".into(),
        decided_at: None,
    };
    assert_eq!(
        serde_json::to_value(offer).unwrap(),
        json!({"id":"offer","projectId":"studio","ownerId":"owner","recipientId":"member",
               "sourceId":"source","title":"Fix sign-in","status":"pending",
               "createdAt":"t","expiresAt":"later","decidedAt":null})
    );
    let body =
        json!({"requestId":"r","sourceId":"source","recipientId":"member","title":"Fix sign-in"});
    assert!(serde_json::from_value::<NewHandoffOffer>(body.clone()).is_ok());
    let mut spoofed = body;
    spoofed["ownerId"] = json!("someone");
    assert!(serde_json::from_value::<NewHandoffOffer>(spoofed).is_err());
}

use crate::support::{Harness, NORTHWIND, person, team};
use axum::http::StatusCode;

const OFFERS: &str = "/v1/projects/northwind/handoffs";
fn input(recipient: &str, source: &str, request: &str) -> serde_json::Value {
    json!({"requestId":request,"sourceId":source,"recipientId":recipient,"title":"Fix sign-in"})
}

#[tokio::test]
async fn offers_are_private_while_workers_are_offline_and_retries_cannot_change_them() {
    let h = Harness::new();
    let t = team(&h).await;
    let third = h.client(&person("Third"));
    third.accept(&t.james.invite().await).await.data();
    let body = input(&t.olivia_membership, "source", "request");
    let result = t.james.post(OFFERS, body.clone()).await;
    assert_eq!(result.str("status"), "pending");
    assert_eq!(result.str("ownerId"), t.james_membership);
    assert_eq!(result.data(), t.james.post(OFFERS, body).await.data());
    assert_eq!(t.olivia.list(OFFERS).await, [result.data().clone()]);
    assert!(third.list(OFFERS).await.is_empty());
    let path = format!("{OFFERS}/{}", result.str("id"));
    for actor in [&third, &t.james] {
        actor
            .post(&format!("{path}/accept"), json!({}))
            .await
            .fails(StatusCode::NOT_FOUND, "handoff_not_found");
    }
    t.olivia
        .post(&format!("{path}/withdraw"), json!({}))
        .await
        .fails(StatusCode::NOT_FOUND, "handoff_not_found");
    t.james
        .post(OFFERS, input(&t.olivia_membership, "source", "another"))
        .await
        .fails(StatusCode::CONFLICT, "handoff_open");
    t.james
        .post(OFFERS, input(&t.olivia_membership, "different", "request"))
        .await
        .fails(StatusCode::CONFLICT, "request_id_reused");
    let accepted = t.olivia.post(&format!("{path}/accept"), json!({})).await;
    assert_eq!(accepted.str("status"), "accepted");
    assert_eq!(
        h.reopen().client(&person("James")).list(OFFERS).await,
        [accepted.data().clone()]
    );
}

#[tokio::test]
async fn accept_and_decline_have_exactly_one_winner() {
    let h = Harness::new();
    let t = team(&h).await;
    let body = input(&t.olivia_membership, "source", "request");
    let id = t.james.post(OFFERS, body).await.str("id");
    let accept = format!("{OFFERS}/{id}/accept");
    let decline = format!("{OFFERS}/{id}/decline");
    let (a, b) = tokio::join!(
        t.olivia.post(&accept, json!({})),
        t.olivia.post(&decline, json!({}))
    );
    let mut wins = 0;
    for (reply, status, actor, path) in [
        (a, "accepted", &t.olivia, accept),
        (b, "declined", &t.olivia, decline),
    ] {
        if reply.status.is_success() {
            wins += 1;
            assert_eq!(reply.str("status"), status);
            assert_eq!(actor.post(&path, json!({})).await.data(), reply.data());
            assert_eq!(t.james.list(OFFERS).await, [reply.data().clone()]);
        } else {
            reply.fails(StatusCode::CONFLICT, "handoff_decided");
        }
    }
    assert_eq!(wins, 1);
}

#[tokio::test]
async fn removal_withdraws_both_directions_even_after_acceptance_and_rejoining() {
    let h = Harness::new();
    let t = team(&h).await;
    let pending = t
        .james
        .post(OFFERS, input(&t.olivia_membership, "s", "r"))
        .await
        .str("id");
    let accepted = t
        .olivia
        .post(OFFERS, input(&t.james_membership, "s", "r"))
        .await
        .str("id");
    t.james
        .post(&format!("{OFFERS}/{accepted}/accept"), json!({}))
        .await
        .data();
    let path = format!("{OFFERS}/{pending}/accept");
    t.james
        .delete(&format!("{NORTHWIND}/members/{}", t.olivia_membership))
        .await
        .data();
    t.olivia
        .post(&path, json!({}))
        .await
        .fails(StatusCode::NOT_FOUND, "project_not_found");
    let listed = t.james.list(OFFERS).await;
    assert_eq!(listed.len(), 2);
    assert!(listed.iter().all(|o| o["status"] == "withdrawn"));
    t.olivia.accept(&t.james.invite().await).await.data();
    assert!(t.olivia.list(OFFERS).await.is_empty());
    t.olivia
        .post(&path, json!({}))
        .await
        .fails(StatusCode::NOT_FOUND, "handoff_not_found");
    t.james
        .post(OFFERS, input(&t.olivia_membership, "s", "next"))
        .await
        .fails(StatusCode::BAD_REQUEST, "invalid_recipient");
}

#[tokio::test]
async fn expired_offers_free_the_chat_for_a_new_offer() {
    let h = Harness::new();
    let t = team(&h).await;
    let id = t
        .james
        .post(OFFERS, input(&t.olivia_membership, "s", "r"))
        .await
        .str("id");
    h.sql(
        "UPDATE handoff_offers SET expires_at='2001-01-01' WHERE id=?1",
        &[&id],
    );
    t.olivia
        .post(&format!("{OFFERS}/{id}/accept"), json!({}))
        .await
        .fails(StatusCode::GONE, "handoff_expired");
    assert_eq!(t.james.list(OFFERS).await[0]["status"], "expired");
    t.james
        .post(OFFERS, input(&t.olivia_membership, "s", "next"))
        .await
        .data();
}

#[tokio::test]
async fn removal_wins_even_if_accept_commits_first() {
    let h = Harness::new();
    let t = team(&h).await;
    let id = t
        .james
        .post(OFFERS, input(&t.olivia_membership, "s", "r"))
        .await
        .str("id");
    let path = format!("{OFFERS}/{id}/accept");
    let remove = format!("{NORTHWIND}/members/{}", t.olivia_membership);
    let (a, b) = tokio::join!(t.olivia.post(&path, json!({})), t.james.delete(&remove));
    b.data();
    if a.status.is_success() {
        assert_eq!(a.str("status"), "accepted");
    } else {
        a.fails(StatusCode::NOT_FOUND, "project_not_found");
    }
    assert_eq!(t.james.list(OFFERS).await[0]["status"], "withdrawn");
}

#[tokio::test]
async fn decline_and_take_back_both_release_the_source() {
    let h = Harness::new();
    let t = team(&h).await;
    for (actor, action, status) in [
        (&t.olivia, "decline", "declined"),
        (&t.james, "withdraw", "withdrawn"),
    ] {
        let body = input(&t.olivia_membership, "s", action);
        let id = t.james.post(OFFERS, body.clone()).await.str("id");
        let path = format!("{OFFERS}/{id}/{action}");
        assert_eq!(actor.post(&path, json!({})).await.str("status"), status);
        assert_eq!(t.james.post(OFFERS, body).await.str("status"), status);
    }
}

#[tokio::test]
async fn an_accepted_offer_ends_once_by_completion_or_withdrawal_and_frees_the_chat() {
    let h = Harness::new();
    let t = team(&h).await;
    for (first, late, status) in [
        ("complete", "withdraw", "completed"),
        ("withdraw", "complete", "withdrawn"),
    ] {
        let body = input(&t.olivia_membership, "chat", first);
        let path = format!("{OFFERS}/{}", t.james.post(OFFERS, body).await.str("id"));
        let post = async |action: &str| {
            let (actor, other) = match action {
                "withdraw" => (&t.james, &t.olivia),
                _ => (&t.olivia, &t.james),
            };
            let url = format!("{path}/{action}");
            other
                .post(&url, json!({}))
                .await
                .fails(StatusCode::NOT_FOUND, "handoff_not_found");
            actor.post(&url, json!({})).await
        };
        post("complete")
            .await
            .fails(StatusCode::CONFLICT, "handoff_decided");
        post("accept").await.data();
        assert_eq!(post(first).await.str("status"), status);
        assert_eq!(post(first).await.str("status"), status);
        post(late)
            .await
            .fails(StatusCode::CONFLICT, "handoff_decided");
    }
    let next = input(&t.olivia_membership, "chat", "next");
    assert_eq!(t.james.post(OFFERS, next).await.str("status"), "pending");
}
