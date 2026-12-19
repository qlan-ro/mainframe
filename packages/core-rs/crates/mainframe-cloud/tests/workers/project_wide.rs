use super::{WORKERS, grant, registration};
use crate::support::{Client, Harness, NORTHWIND, person, team};
use axum::http::StatusCode;
use serde_json::{Value, json};

fn project_wide(request: &str, public_id: &str) -> Value {
    json!({"requestId":request, "name":"Build Server", "publicId":public_id, "projectWide":true})
}

async fn workspace(member: &Client, worker: &str) -> Value {
    member.get(&format!("{WORKERS}/{worker}")).await.data()["workspaceId"].clone()
}

async fn join(h: &Harness, owner: &Client, name: &str) -> (Client, String) {
    let member = h.client(&person(name));
    let email = format!("{}@example.test", name.to_lowercase());
    let id = member
        .accept(&owner.invite(&email).await)
        .await
        .str("membershipId");
    (member, id)
}

#[tokio::test]
async fn project_wide_registration_grants_current_members_and_every_new_joiner() {
    let h = Harness::new();
    let t = team(&h).await;
    let owner_only = t.james.post(WORKERS, registration()).await;
    assert_eq!(owner_only.data()["projectWide"], false);
    let shared = t
        .james
        .post(WORKERS, project_wide("build", "build_01"))
        .await;
    let key = shared.str("id");
    assert_eq!(shared.data()["projectWide"], true);
    assert_eq!(shared.data()["revision"], 1);
    let mut members = vec![t.james_membership.clone(), t.olivia_membership.clone()];
    members.sort();
    assert_eq!(shared.data()["grantedMembershipIds"], json!(members));
    let olivia = workspace(&t.olivia, &key).await;
    assert!(olivia.is_string());
    assert_ne!(olivia, shared.data()["workspaceId"]);

    let retired = t
        .james
        .post(WORKERS, project_wide("old", "old_01"))
        .await
        .str("id");
    t.james
        .post(
            &format!("{WORKERS}/{retired}/retire"),
            json!({"revision":1,"requestId":"end"}),
        )
        .await
        .data();
    let (sam, sam_id) = join(&h, &t.james, "Sam").await;
    let listed = sam.list(WORKERS).await;
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0]["id"], key);
    assert!(listed[0]["workspaceId"].is_string());
    let after = t.james.get(&format!("{WORKERS}/{key}")).await;
    assert_eq!(after.data()["revision"], 2);
    assert!(
        after.data()["grantedMembershipIds"]
            .as_array()
            .unwrap()
            .contains(&json!(sam_id))
    );
    let unchanged = t
        .james
        .get(&format!("{WORKERS}/{}", owner_only.str("id")))
        .await;
    assert_eq!(unchanged.data(), owner_only.data());
}

#[tokio::test]
async fn rejoining_gets_a_fresh_workspace_and_never_restores_revoked_access() {
    let h = Harness::new();
    let t = team(&h).await;
    let key = t
        .james
        .post(WORKERS, project_wide("build", "build_01"))
        .await
        .str("id");
    let old = &t.olivia_membership;
    let before = workspace(&t.olivia, &key).await;
    grant(&t.james, &key, old, 1, false).await.data();
    assert!(t.olivia.list(WORKERS).await.is_empty());
    let retry = t
        .james
        .post(WORKERS, project_wide("build", "build_01"))
        .await;
    assert_eq!(
        retry.data()["grantedMembershipIds"],
        json!([t.james_membership])
    );
    let mut changed = project_wide("build", "build_01");
    changed["projectWide"] = json!(false);
    t.james
        .post(WORKERS, changed)
        .await
        .fails(StatusCode::CONFLICT, "request_id_reused");

    t.james
        .delete(&format!("{NORTHWIND}/members/{old}"))
        .await
        .data();
    let new = t
        .olivia
        .accept(&t.james.invite("olivia@example.test").await)
        .await
        .str("membershipId");
    let now = workspace(&t.olivia, &key).await;
    assert!(now.is_string());
    assert_ne!(now, before);
    let worker = t.james.get(&format!("{WORKERS}/{key}")).await;
    assert_eq!(worker.data()["revision"], 3);
    assert!(
        !worker.data()["grantedMembershipIds"]
            .as_array()
            .unwrap()
            .contains(&json!(old))
    );
    grant(&t.james, &key, &new, 2, false)
        .await
        .fails(StatusCode::CONFLICT, "stale_revision");
}

#[tokio::test]
async fn migrated_workers_stay_owner_only_for_new_members() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cloud.db");
    let db = rusqlite::Connection::open(&path).unwrap();
    for schema in [
        include_str!("../../src/schema.sql"),
        include_str!("../../src/artifacts/schema.sql"),
        include_str!("../../src/templates/schema.sql"),
        include_str!("../../src/shares/schema.sql"),
        include_str!("../../src/knowledge.sql"),
        include_str!("../../src/workers/schema.sql"),
        include_str!("../../src/bots/schema.sql"),
    ] {
        db.execute_batch(schema).unwrap();
    }
    db.execute_batch("
        CREATE TABLE branch_sources (share_id TEXT PRIMARY KEY, ticket_hash BLOB UNIQUE NOT NULL);
        INSERT INTO users VALUES ('u','idp|james','james@example.test','James','2026-01-01');
        INSERT INTO projects VALUES ('northwind','Northwind','2026-01-01');
        INSERT INTO memberships VALUES ('m','northwind','u','owner','2026-01-01',NULL);
        INSERT INTO project_workers (id, project_id, name, public_id) VALUES ('w','northwind','Old','old_01');
        INSERT INTO worker_grants VALUES ('w','m','ws',1);
        PRAGMA user_version=8;
    ").unwrap();
    drop(db);
    let store = mainframe_cloud::CloudStore::open(&path).unwrap();
    let h = Harness { dir, store };
    let james = h.client(&person("James"));
    let (olivia, _) = join(&h, &james, "Olivia").await;
    assert!(olivia.list(WORKERS).await.is_empty());
    let worker = james.get(&format!("{WORKERS}/w")).await;
    assert_eq!(worker.data()["projectWide"], false);
    assert_eq!(worker.data()["revision"], 1);
}
