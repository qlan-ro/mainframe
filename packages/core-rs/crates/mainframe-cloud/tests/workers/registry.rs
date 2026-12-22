use super::{WORKERS, grant, registration};
use crate::support::{Harness, NORTHWIND, team};
use axum::http::StatusCode;
use serde_json::json;

#[tokio::test]
async fn only_the_owner_can_manage_access_and_only_the_caller_sees_their_workspace() {
    let h = Harness::new();
    let t = team(&h).await;
    let id = &t.olivia_membership;
    let worker = t.james.post(WORKERS, registration()).await;
    let key = worker.str("id");
    let path = format!("{WORKERS}/{key}");
    assert_ne!(key, "studio_01");
    assert_eq!(
        worker.data(),
        &json!({
            "id":key, "projectId":"northwind", "name":"Studio Server", "publicId":"studio_01",
            "retiredAt":null, "revision":1, "projectWide":false, "grantedMembershipIds":[t.james_membership],
            "workspaceId":worker.str("workspaceId")
        })
    );
    assert!(t.olivia.list(WORKERS).await.is_empty());
    t.olivia
        .get(&path)
        .await
        .fails(StatusCode::NOT_FOUND, "worker_not_found");
    t.olivia
        .post(WORKERS, registration())
        .await
        .fails(StatusCode::FORBIDDEN, "owner_required");
    grant(&t.olivia, &key, id, 1, true)
        .await
        .fails(StatusCode::FORBIDDEN, "owner_required");
    grant(&t.james, &key, id, 1, true).await.data();
    let view = t.olivia.get(&path).await;
    assert_ne!(view.str("workspaceId"), worker.str("workspaceId"));
    assert!(view.data().get("grantedMembershipIds").is_none());
    t.olivia
        .post(
            &format!("{path}/retire"),
            json!({"revision":2,"requestId":"end"}),
        )
        .await
        .fails(StatusCode::FORBIDDEN, "owner_required");
}

#[tokio::test]
async fn retries_return_current_access_and_stale_changes_cannot_restore_it() {
    let h = Harness::new();
    let t = team(&h).await;
    let id = &t.olivia_membership;
    let a = t.james.post(WORKERS, registration()).await;
    let key = a.str("id");
    assert_eq!(t.james.post(WORKERS, registration()).await.data(), a.data());
    let mut different = registration();
    different["publicId"] = json!("other");
    t.james
        .post(WORKERS, different)
        .await
        .fails(StatusCode::CONFLICT, "request_id_reused");
    let (a, b) = tokio::join!(
        grant(&t.james, &key, id, 1, true),
        grant(&t.james, &key, id, 1, true)
    );
    assert_eq!(a.data(), b.data());
    let revoked = grant(&t.james, &key, id, 2, false).await;
    assert_eq!(revoked.data()["revision"], 3);
    assert_eq!(
        grant(&t.james, &key, id, 1, true).await.data(),
        revoked.data()
    );
    grant(&t.james, &key, id, 2, true)
        .await
        .fails(StatusCode::CONFLICT, "stale_revision");
    t.james
        .put(
            &format!("{WORKERS}/{key}/grants/{id}"),
            json!({"requestId":format!("edit-{id}-1-true"),"revision":3,"granted":true}),
        )
        .await
        .fails(StatusCode::CONFLICT, "request_id_reused");
    assert!(t.olivia.list(WORKERS).await.is_empty());
}

#[tokio::test]
async fn joining_again_requires_a_new_grant_and_a_different_workspace() {
    let h = Harness::new();
    let t = team(&h).await;
    let key = t.james.post(WORKERS, registration()).await.str("id");
    let old = &t.olivia_membership;
    grant(&t.james, &key, old, 1, true).await.data();
    let before = t.olivia.list(WORKERS).await[0]["workspaceId"].clone();
    t.james
        .delete(&format!("{NORTHWIND}/members/{old}"))
        .await
        .data();
    t.olivia
        .get(WORKERS)
        .await
        .fails(StatusCode::NOT_FOUND, "project_not_found");
    let new = t
        .olivia
        .accept(&t.james.invite("olivia@example.test").await)
        .await
        .str("membershipId");
    assert!(t.olivia.list(WORKERS).await.is_empty());
    assert_eq!(
        t.james.list(WORKERS).await[0]["grantedMembershipIds"],
        json!([t.james_membership])
    );
    grant(&t.james, &key, old, 3, true)
        .await
        .fails(StatusCode::NOT_FOUND, "member_not_found");
    grant(&t.james, &key, &new, 3, true).await.data();
    assert_ne!(t.olivia.list(WORKERS).await[0]["workspaceId"], before);
}

#[tokio::test]
async fn registration_rejects_private_fields_and_grants_never_cross_projects() {
    let h = Harness::new();
    let t = team(&h).await;
    for field in ["endpoint", "token", "transcript", "path", "workspaceId"] {
        let mut input = registration();
        input[field] = json!("private");
        t.james
            .post(WORKERS, input)
            .await
            .fails(StatusCode::UNPROCESSABLE_ENTITY, "invalid_body");
    }
    for value in [
        "",
        "/tmp/work",
        "https://example.test",
        "localhost:3100",
        "two words",
    ] {
        let mut input = registration();
        input["publicId"] = json!(value);
        t.james
            .post(WORKERS, input)
            .await
            .fails(StatusCode::BAD_REQUEST, "invalid_request");
    }
    let key = t.james.post(WORKERS, registration()).await.str("id");
    let other = t
        .james
        .post("/v1/projects", json!({"id":"other","name":"Other"}))
        .await;
    grant(&t.james, &key, &other.str("membershipId"), 1, true)
        .await
        .fails(StatusCode::NOT_FOUND, "member_not_found");
    t.james
        .get(&format!("/v1/projects/other/workers/{key}"))
        .await
        .fails(StatusCode::NOT_FOUND, "worker_not_found");
    t.james
        .post("/v1/projects/other/shares", super::share(&key))
        .await
        .fails(StatusCode::NOT_FOUND, "worker_not_found");
}

#[tokio::test]
async fn the_new_owner_can_manage_a_worker_without_inheriting_workspace_access() {
    let h = Harness::new();
    let t = team(&h).await;
    let key = t.james.post(WORKERS, registration()).await.str("id");
    t.james
        .post(
            &format!("{NORTHWIND}/transfer"),
            json!({"membershipId":t.olivia_membership}),
        )
        .await
        .data();
    let managed = t.olivia.get(&format!("{WORKERS}/{key}")).await;
    assert_eq!(managed.data()["workspaceId"], json!(null));
    assert_eq!(
        managed.data()["grantedMembershipIds"],
        json!([t.james_membership])
    );
    t.olivia
        .post(super::SHARES, super::share(&key))
        .await
        .fails(StatusCode::NOT_FOUND, "worker_not_found");
    grant(&t.james, &key, &t.olivia_membership, 1, true)
        .await
        .fails(StatusCode::FORBIDDEN, "owner_required");
    let active = grant(&t.olivia, &key, &t.olivia_membership, 1, true).await;
    assert!(active.data()["workspaceId"].is_string());
}

#[tokio::test]
async fn migration_preserves_active_personal_shares_without_worker_access() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cloud.db");
    let db = rusqlite::Connection::open(&path).unwrap();
    for schema in [
        include_str!("../../src/schema.sql"),
        include_str!("../../src/artifacts/schema.sql"),
        include_str!("../../src/templates/schema.sql"),
        include_str!("../../src/shares/schema.sql"),
        include_str!("../../src/knowledge.sql"),
    ] {
        db.execute_batch(schema).unwrap();
    }
    db.execute_batch("
        INSERT INTO users VALUES ('u','idp|james','james@example.test','James','2026-01-01');
        INSERT INTO projects VALUES ('northwind','Northwind','2026-01-01');
        INSERT INTO memberships VALUES ('m','northwind','u','owner','2026-01-01',NULL);
        INSERT INTO shares VALUES ('old','northwind','m','req','branch_8kf5Mavp9LWgkT-Hw4J_e','project',1,'2026-01-01',NULL);
        PRAGMA user_version=5;
    ").unwrap();
    drop(db);
    let store = mainframe_cloud::CloudStore::open(&path).unwrap();
    let h = Harness { dir, store };
    let james = h.client(&crate::support::person("James"));
    james.post(WORKERS, registration()).await.data();
    let olivia = h.client(&crate::support::person("Olivia"));
    olivia
        .accept(&james.invite("olivia@example.test").await)
        .await
        .data();
    let existing = olivia.get(&format!("{}/old", super::SHARES)).await;
    assert_eq!(existing.str("ownerId"), "m");
    assert!(existing.data().get("workerId").is_none());
    assert!(olivia.list(WORKERS).await.is_empty());
}

#[tokio::test]
async fn a_full_project_allows_retries_and_replacements() {
    let h = Harness::new();
    let owner = team(&h).await.james;
    let first = owner.post(WORKERS, registration()).await.str("id");
    for i in 1..32 {
        let id = format!("worker_{i}");
        owner
            .post(
                WORKERS,
                json!({"requestId":id,"name":"Worker","publicId":id}),
            )
            .await
            .data();
    }
    let next = json!({"requestId":"next","name":"Worker","publicId":"next"});
    owner
        .post(WORKERS, next.clone())
        .await
        .fails(StatusCode::TOO_MANY_REQUESTS, "worker_limit");
    assert_eq!(owner.post(WORKERS, registration()).await.str("id"), first);
    owner
        .post(
            &format!("{WORKERS}/{first}/retire"),
            json!({"revision":1,"requestId":"remove"}),
        )
        .await
        .data();
    owner.post(WORKERS, next).await.data();
}
