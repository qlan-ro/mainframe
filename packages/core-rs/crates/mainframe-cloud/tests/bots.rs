mod access;
mod editing;

use axum::http::StatusCode;
use serde_json::{Value, json};

use crate::support::{Client, Harness, Reply, Team, person, team};
use crate::workers::{WORKERS, grant, registration};

pub(crate) const BOTS: &str = "/v1/projects/northwind/shared-bots";
const TEMPLATES: &str = "/v1/projects/northwind/bot-templates";

pub(crate) struct Setup {
    pub worker: String,
    pub template: String,
}

/// James registers Studio Server and publishes a Designer template at revision 1.
pub(crate) async fn setup(t: &Team) -> Setup {
    let worker = t.james.post(WORKERS, registration()).await.str("id");
    let template = t
        .james
        .post(
            TEMPLATES,
            json!({"name":"Designer", "instructions":"Review contrast.",
                "skills":["accessibility"], "adapterId":"claude", "model":"sonnet",
                "delegation":"ask", "requestId":"designer"}),
        )
        .await
        .str("id");
    Setup { worker, template }
}

pub(crate) fn new_bot(s: &Setup, revision: i64, request_id: &str) -> Value {
    json!({"workerId":s.worker, "templateId":s.template, "templateRevision":revision,
        "name":"Shared Designer", "requestId":request_id})
}

pub(crate) async fn create(owner: &Client, s: &Setup) -> Reply {
    owner.post(BOTS, new_bot(s, 1, "shared")).await
}

#[tokio::test]
async fn only_an_owner_with_a_live_worker_grant_creates_from_the_reviewed_revision() {
    let h = Harness::new();
    let t = team(&h).await;
    let s = setup(&t).await;
    grant(&t.james, &s.worker, &t.olivia_membership, 1, true)
        .await
        .data();
    t.olivia
        .post(BOTS, new_bot(&s, 1, "olivia"))
        .await
        .fails(StatusCode::FORBIDDEN, "owner_required");
    let mut private = new_bot(&s, 1, "private");
    private["transcript"] = json!("my question");
    t.james
        .post(BOTS, private)
        .await
        .fails(StatusCode::UNPROCESSABLE_ENTITY, "invalid_body");
    let mut path = new_bot(&s, 1, "path");
    path["name"] = json!("/Users/james/designer");
    t.james
        .post(BOTS, path)
        .await
        .fails(StatusCode::BAD_REQUEST, "invalid_request");
    t.james
        .post(BOTS, new_bot(&s, 2, "ahead"))
        .await
        .fails(StatusCode::CONFLICT, "stale_revision");
    grant(&t.james, &s.worker, &t.james_membership, 2, false)
        .await
        .data();
    create(&t.james, &s)
        .await
        .fails(StatusCode::NOT_FOUND, "worker_not_found");
    grant(&t.james, &s.worker, &t.james_membership, 3, true)
        .await
        .data();
    let bot = create(&t.james, &s).await;
    let expected = json!({"projectId":"northwind", "workerId":s.worker,
        "templateId":s.template, "templateRevision":1, "name":"Shared Designer",
        "adapterId":"claude", "model":"sonnet", "createdBy":t.james_membership});
    for (key, value) in expected.as_object().unwrap() {
        assert_eq!(&bot.data()[key], value, "{key}");
    }
    assert!(bot.data().get("instructions").is_none());
    assert_eq!(create(&t.james, &s).await.str("id"), bot.str("id"));
    let mut renamed = new_bot(&s, 1, "shared");
    renamed["name"] = json!("Other");
    t.james
        .post(BOTS, renamed)
        .await
        .fails(StatusCode::CONFLICT, "request_id_reused");
}

#[tokio::test]
async fn a_changed_template_needs_a_fresh_review_but_a_retry_keeps_its_bot() {
    let h = Harness::new();
    let t = team(&h).await;
    let s = setup(&t).await;
    let bot = create(&t.james, &s).await.str("id");
    let replace = json!({"revision":1, "name":"Designer", "instructions":"Changed.",
        "skills":[], "delegation":"ask"});
    let path = format!("{TEMPLATES}/{}", s.template);
    t.james.patch(&path, replace).await.data();
    assert_eq!(create(&t.james, &s).await.str("id"), bot);
    t.james
        .post(BOTS, new_bot(&s, 1, "again"))
        .await
        .fails(StatusCode::CONFLICT, "stale_revision");
    let second = t.james.post(BOTS, new_bot(&s, 2, "again")).await;
    assert_eq!(second.data()["templateRevision"], 2);
    let ticket = t
        .james
        .post(&format!("{BOTS}/{bot}/access"), json!({}))
        .await
        .str("ticket");
    let check = json!({"projectId":"northwind", "workerId":s.worker, "botId":bot, "ticket":ticket});
    let reply = h.anonymous().post("/v1/bot-access/check", check).await;
    assert_eq!(reply.data()["bot"]["instructions"], "Review contrast.");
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
