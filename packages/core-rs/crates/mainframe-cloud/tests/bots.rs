mod access;
mod editing;
mod standing;

use axum::http::StatusCode;
use serde_json::{Value, json};

use crate::support::{Client, Harness, Reply, Team, person, team};
use crate::workers::{WORKERS, grant, registration};

pub(crate) const BOTS: &str = "/v1/projects/northwind/shared-bots";
pub(crate) const TEMPLATES: &str = "/v1/projects/northwind/bot-templates";

pub(crate) struct Setup {
    pub worker: String,
}

/// James registers Studio Server.
pub(crate) async fn setup(t: &Team) -> Setup {
    let worker = t.james.post(WORKERS, registration()).await.str("id");
    Setup { worker }
}

pub(crate) fn new_bot(s: &Setup, request_id: &str) -> Value {
    json!({"workerId":s.worker, "name":"Shared Designer", "instructions":"Review contrast.",
        "skills":["accessibility"], "adapterId":"claude", "model":"sonnet",
        "requestId":request_id})
}

pub(crate) async fn create(owner: &Client, s: &Setup) -> Reply {
    owner.post(BOTS, new_bot(s, "shared")).await
}

#[tokio::test]
async fn only_an_owner_with_a_live_worker_grant_creates_a_bot() {
    let h = Harness::new();
    let t = team(&h).await;
    let s = setup(&t).await;
    grant(&t.james, &s.worker, &t.olivia_membership, 1, true)
        .await
        .data();
    t.olivia
        .post(BOTS, new_bot(&s, "olivia"))
        .await
        .fails(StatusCode::FORBIDDEN, "owner_required");
    for (field, value, status, code) in [
        ("transcript", json!("my question"), 422, "invalid_body"),
        (
            "name",
            json!("/Users/james/designer"),
            400,
            "invalid_request",
        ),
        (
            "instructions",
            json!("x".repeat(50_001)),
            400,
            "invalid_request",
        ),
        ("skills", json!(["../secrets"]), 400, "invalid_request"),
    ] {
        let mut body = new_bot(&s, "refused");
        body[field] = value;
        let status = StatusCode::from_u16(status).unwrap();
        t.james.post(BOTS, body).await.fails(status, code);
    }
    grant(&t.james, &s.worker, &t.james_membership, 2, false)
        .await
        .data();
    create(&t.james, &s)
        .await
        .fails(StatusCode::NOT_FOUND, "worker_not_found");
    assert!(t.olivia.list(BOTS).await.is_empty(), "nothing half-made");
    grant(&t.james, &s.worker, &t.james_membership, 3, true)
        .await
        .data();
    let bot = create(&t.james, &s).await;
    let expected = json!({"projectId":"northwind", "workerId":s.worker, "name":"Shared Designer",
        "adapterId":"claude", "model":"sonnet", "createdBy":t.james_membership});
    for (key, value) in expected.as_object().unwrap() {
        assert_eq!(&bot.data()[key], value, "{key}");
    }
    assert!(bot.data().get("instructions").is_none());
}

#[tokio::test]
async fn a_retry_returns_the_bot_it_created_and_leaves_no_template() {
    let h = Harness::new();
    let t = team(&h).await;
    let s = setup(&t).await;
    let bot = create(&t.james, &s).await.str("id");
    assert_eq!(create(&t.james, &s).await.str("id"), bot);
    for (field, value) in [
        ("name", json!("Other")),
        ("instructions", json!("Other.")),
        ("skills", json!([])),
        ("adapterId", json!("codex")),
    ] {
        let mut other = new_bot(&s, "shared");
        other[field] = value;
        t.james
            .post(BOTS, other)
            .await
            .fails(StatusCode::CONFLICT, "request_id_reused");
    }
    assert_eq!(t.james.list(BOTS).await.len(), 1);
    assert!(t.james.list(TEMPLATES).await.is_empty());
    let ticket = t
        .james
        .post(&format!("{BOTS}/{bot}/access"), json!({}))
        .await
        .str("ticket");
    let check = json!({"projectId":"northwind", "workerId":s.worker, "botId":bot, "ticket":ticket});
    let reply = h.anonymous().post("/v1/bot-access/check", check).await;
    assert_eq!(reply.data()["bot"]["instructions"], "Review contrast.");
    assert_eq!(reply.data()["bot"]["skills"], json!(["accessibility"]));
}

#[tokio::test]
async fn only_live_grantees_of_the_bot_worker_see_it() {
    let h = Harness::new();
    let t = team(&h).await;
    let s = setup(&t).await;
    let bot = create(&t.james, &s).await.data().clone();
    assert!(t.olivia.list(BOTS).await.is_empty());
    let olivia = &t.olivia_membership;
    grant(&t.james, &s.worker, olivia, 1, true).await.data();
    assert_eq!(bot["workerName"], "Studio Server");
    assert_eq!(bot["audienceRevision"], 1);
    let mut updated = bot.clone();
    updated["audienceRevision"] = json!(2);
    assert_eq!(t.olivia.list(BOTS).await, vec![updated]);
    grant(&t.james, &s.worker, olivia, 2, false).await.data();
    assert!(t.olivia.list(BOTS).await.is_empty());
    let sam = h.client(&person("Sam"));
    sam.get(BOTS)
        .await
        .fails(StatusCode::NOT_FOUND, "project_not_found");
    t.james
        .post(
            &format!("{WORKERS}/{}/retire", s.worker),
            json!({"revision":3,"requestId":"end"}),
        )
        .await
        .data();
    assert!(t.james.list(BOTS).await.is_empty());
}

#[tokio::test]
async fn version_six_projects_gain_shared_bots_after_upgrade() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cloud.db");
    let db = rusqlite::Connection::open(&path).unwrap();
    for schema in [
        include_str!("../src/schema.sql"),
        include_str!("../src/artifacts/schema.sql"),
        include_str!("../src/templates/schema.sql"),
        include_str!("../src/shares/schema.sql"),
        include_str!("../src/knowledge.sql"),
        include_str!("../src/workers/schema.sql"),
        "PRAGMA user_version=6;",
    ] {
        db.execute_batch(schema).unwrap();
    }
    drop(db);
    let store = mainframe_cloud::CloudStore::open(&path).unwrap();
    let h = Harness { dir, store };
    let t = team(&h).await;
    let s = setup(&t).await;
    create(&t.james, &s).await.data();
}

#[tokio::test]
async fn leaving_out_the_optional_purpose_keeps_it_and_an_empty_string_clears_it() {
    let h = Harness::new();
    let t = team(&h).await;
    let s = setup(&t).await;
    let mut body = new_bot(&s, "purpose");
    body["purpose"] = json!("Review designs");
    let id = t.james.post(BOTS, body).await.str("id");
    let path = format!("{BOTS}/{id}");
    let mut edit = json!({"revision":1, "name":"New name", "instructions":"Review contrast.", "audience":"project"});
    let saved = t.james.put(&path, edit.clone()).await;
    assert_eq!(saved.data()["name"], "New name");
    assert_eq!(saved.data()["purpose"], "Review designs");
    edit["revision"] = json!(2);
    edit["purpose"] = json!("");
    assert!(
        t.james
            .put(&path, edit)
            .await
            .data()
            .get("purpose")
            .is_none()
    );
}

#[tokio::test]
async fn upgrading_a_populated_version_27_store_preserves_shared_bots() {
    let h = Harness::new();
    let t = team(&h).await;
    let s = setup(&t).await;
    let bot = create(&t.james, &s).await.data().clone();
    let path = h.db_path();
    drop((t, h.store));
    let db = rusqlite::Connection::open(&path).unwrap();
    db.execute_batch(
        "DROP TRIGGER purpose_recorded; DROP TRIGGER purpose_updated;
        DROP TRIGGER note_updated; ALTER TABLE shared_bots DROP COLUMN purpose;
        DROP TABLE shared_bot_receipts; PRAGMA user_version=27;",
    )
    .unwrap();
    drop(db);
    let store = mainframe_cloud::CloudStore::open(&path).unwrap();
    let upgraded = Harness { dir: h.dir, store };
    let james = upgraded.client(&person("James"));
    assert_eq!(james.list(BOTS).await, vec![bot]);
}
