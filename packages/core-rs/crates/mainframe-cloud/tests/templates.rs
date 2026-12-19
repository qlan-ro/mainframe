use axum::http::{Method, StatusCode};
use mainframe_cloud::{CloudStore, CloudStoreError};
use serde_json::{Value, json};

use crate::support::{Client, Harness, NORTHWIND, person, team};

const TEMPLATES: &str = "/v1/projects/northwind/bot-templates";

fn designer(request_id: &str) -> Value {
    json!({
        "name": "Designer",
        "instructions": "Review layout hierarchy and contrast.",
        "skills": ["design-critique", "accessibility"],
        "adapterId": "claude",
        "model": "claude-sonnet-4-5",
        "delegation": "ask",
        "requestId": request_id,
    })
}

fn replace_body(revision: i64, name: &str, instructions: &str, delegation: &str) -> Value {
    json!({
        "revision": revision,
        "name": name,
        "instructions": instructions,
        "skills": ["accessibility"],
        "delegation": delegation,
    })
}

async fn publish_designer(client: &Client, request_id: &str) -> (Value, String) {
    let created = client
        .post(TEMPLATES, designer(request_id))
        .await
        .data()
        .clone();
    let path = format!("{TEMPLATES}/{}", created["id"].as_str().unwrap());
    (created, path)
}

#[tokio::test]
async fn owner_publishes_members_list_and_reopen_preserves_templates() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let (created, path) = publish_designer(&team.james, "req-designer-1").await;

    assert_eq!(created["name"], "Designer");
    assert_eq!(
        created["instructions"],
        "Review layout hierarchy and contrast."
    );
    assert_eq!(
        created["skills"],
        json!(["design-critique", "accessibility"])
    );
    assert_eq!(created["adapterId"], "claude");
    assert_eq!(created["model"], "claude-sonnet-4-5");
    assert_eq!(created["delegation"], "ask");
    assert_eq!(created["revision"], 1);
    assert_eq!(created["authorId"], team.james_membership);
    assert_eq!(created["updatedBy"], team.james_membership);

    assert_eq!(team.olivia.list(TEMPLATES).await, vec![created.clone()]);
    assert_eq!(team.olivia.get(&path).await.data(), &created);

    drop(team);
    let harness = harness.reopen();
    let olivia = harness.client(&person("Olivia"));
    assert_eq!(olivia.list(TEMPLATES).await, vec![created]);
}

#[tokio::test]
async fn replace_uses_optimistic_revision_and_rejects_stale_updates() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let (_, path) = publish_designer(&team.james, "req-1").await;

    let updated = team
        .james
        .patch(
            &path,
            json!({
                "revision": 1, "name": "Senior Designer", "instructions": "Updated.",
                "skills": ["design-critique"], "adapterId": "codex", "model": null, "delegation": "manual",
            }),
        )
        .await
        .data()
        .clone();
    assert_eq!(updated["revision"], 2);
    assert_eq!(updated["name"], "Senior Designer");
    assert_eq!(updated["delegation"], "manual");
    assert_eq!(updated["model"], Value::Null);

    team.james
        .patch(
            &path,
            replace_body(1, "Stale overwrite", "Should fail.", "ask"),
        )
        .await
        .fails(StatusCode::CONFLICT, "stale_revision");
    assert_eq!(team.olivia.get(&path).await.data(), &updated);
}

#[tokio::test]
async fn publish_is_idempotent_on_same_request_id_and_rejects_reuse_with_different_content() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let (first, _) = publish_designer(&team.james, "req-same").await;
    let (retry, _) = publish_designer(&team.james, "req-same").await;
    assert_eq!(retry, first);

    let different = json!({
        "name": "Copywriter", "instructions": "Different", "skills": [],
        "delegation": "ask", "requestId": "req-same",
    });
    team.james
        .post(TEMPLATES, different)
        .await
        .fails(StatusCode::CONFLICT, "request_id_reused");
}

#[tokio::test]
async fn only_current_owner_can_publish_or_replace_including_after_transfer() {
    let harness = Harness::new();
    let team = team(&harness).await;

    team.olivia
        .post(TEMPLATES, designer("req-olivia"))
        .await
        .fails(StatusCode::FORBIDDEN, "owner_required");

    let (_, path) = publish_designer(&team.james, "req-james").await;
    team.olivia
        .patch(&path, replace_body(1, "Hijacked", "No", "ask"))
        .await
        .fails(StatusCode::FORBIDDEN, "owner_required");

    let transfer = json!({ "membershipId": team.olivia_membership });
    team.james
        .post(&format!("{NORTHWIND}/transfer"), transfer)
        .await
        .data();

    team.james
        .patch(&path, replace_body(1, "Former owner", "No", "ask"))
        .await
        .fails(StatusCode::FORBIDDEN, "owner_required");

    let replaced = team
        .olivia
        .patch(&path, replace_body(1, "Designer v2", "Updated.", "manual"))
        .await
        .data()
        .clone();
    assert_eq!(replaced["revision"], 2);
    assert_eq!(replaced["updatedBy"], team.olivia_membership);
}

#[tokio::test]
async fn removed_member_and_anonymous_caller_fail_closed() {
    let harness = Harness::new();
    let team = team(&harness).await;
    let (_, path) = publish_designer(&team.james, "req-james").await;

    team.james
        .delete(&format!("{NORTHWIND}/members/{}", team.olivia_membership))
        .await
        .data();
    team.olivia
        .get(TEMPLATES)
        .await
        .fails(StatusCode::NOT_FOUND, "project_not_found");
    team.olivia
        .get(&path)
        .await
        .fails(StatusCode::NOT_FOUND, "project_not_found");

    harness
        .anonymous()
        .send(Method::GET, TEMPLATES, None, &[])
        .await
        .fails(StatusCode::UNAUTHORIZED, "unauthenticated");
}

#[tokio::test]
async fn rejects_private_or_unknown_fields_and_invalid_skills() {
    let harness = Harness::new();
    let team = team(&harness).await;

    for (field, value) in [
        ("chatId", json!("chat-123")),
        ("memory", json!("private memory")),
        ("credentials", json!("sk-secret")),
        ("myInstructions", json!("personal pref")),
        ("path", json!("/Users/james/secret")),
        ("files", json!(["secret.md"])),
    ] {
        let mut body = designer("req-bad");
        body[field] = value;
        let reply = team.james.post(TEMPLATES, body).await;
        assert_eq!(reply.status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(reply.body["code"], "invalid_body");
    }

    let bad_skill =
        json!({"name": "Bad", "skills": ["../secrets"], "delegation": "ask", "requestId": "r1"});
    team.james
        .post(TEMPLATES, bad_skill)
        .await
        .fails(StatusCode::BAD_REQUEST, "invalid_request");

    let bad_mode = json!({"name": "Bad", "skills": [], "delegation": "auto", "requestId": "r2"});
    team.james
        .post(TEMPLATES, bad_mode)
        .await
        .fails(StatusCode::BAD_REQUEST, "invalid_request");
}

#[tokio::test]
async fn upgrades_existing_v2_database_to_v3_safely_and_rejects_future_schema() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("v2.db");
    {
        let conn = rusqlite::Connection::open(&path).unwrap();
        conn.execute_batch(include_str!("../src/schema.sql"))
            .unwrap();
        conn.execute_batch(include_str!("../src/artifacts/schema.sql"))
            .unwrap();
        conn.pragma_update(None, "user_version", 2_i64).unwrap();
    }

    let store = CloudStore::open(&path).unwrap();
    let conn = rusqlite::Connection::open(&path).unwrap();
    let version: i64 = conn
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .unwrap();
    assert_eq!(version, 5);
    drop(store);

    conn.pragma_update(None, "user_version", 99_i64).unwrap();
    let err = CloudStore::open(&path).unwrap_err();
    assert!(matches!(
        err,
        CloudStoreError::NewerSchema {
            found: 99,
            supported: 5
        }
    ));
}
