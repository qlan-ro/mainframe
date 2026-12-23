use crate::support::{Client, Harness, ISSUES, NORTHWIND, Reply, Team, device, person, team};
use axum::http::StatusCode;
use mainframe_cloud::StorageLimits;
use serde_json::{Value, json};

const FULL: StatusCode = StatusCode::PAYLOAD_TOO_LARGE;
const RECORDS: i64 = 100 << 20;
const LIBRARY: &str = "/v1/projects/northwind/artifacts";

fn version(request: &str, kib: usize) -> Value {
    json!({"requestId":request, "expectedVersion":0, "note":"", "bundle":{
        "title":"Report", "entrypoint":"index.html",
        "files":[{"path":"index.html", "contentBase64":"QUFB".repeat(kib * 256)}]
    }})
}

async fn create(client: &Client, id: &str) -> Reply {
    client
        .post("/v1/projects", json!({"id":id, "name":id}))
        .await
}

async fn publish(client: &Client, project: &str, request: &str) -> Reply {
    let path = format!("/v1/projects/{project}/artifacts");
    client.post(&path, version(request, 64)).await
}

fn number(h: &Harness, sql: &str) -> i64 {
    let conn = rusqlite::Connection::open(h.db_path()).unwrap();
    conn.query_row(sql, [], |row| row.get(0)).unwrap()
}

fn edit(h: &Harness, sql: &str) {
    let conn = rusqlite::Connection::open(h.db_path()).unwrap();
    conn.execute_batch(&format!("PRAGMA foreign_keys = ON; {sql}"))
        .unwrap();
}

/// Room for two 64 KiB versions, but not three.
fn two_versions() -> u64 {
    160 << 10
}

#[tokio::test]
async fn an_account_can_own_fifty_projects() {
    let h = Harness::new();
    let james = h.client(&person("James"));
    for n in 0..50 {
        create(&james, &format!("p{n}")).await.data();
    }
    create(&james, "p50")
        .await
        .fails(StatusCode::CONFLICT, "project_limit");
    create(&james, "p7").await.data();
    let olivia = h.client(&person("Olivia"));
    create(&olivia, "p50").await.data();
    james.delete("/v1/projects/p7").await.data();
    create(&james, "p51").await.data();
}

#[tokio::test]
async fn a_full_project_refuses_versions_and_keeps_serving_what_it_has() {
    let h = Harness::limited(StorageLimits {
        project_bytes: two_versions(),
        ..StorageLimits::default()
    });
    let t = team(&h).await;
    let first = publish(&t.james, "northwind", "one").await;
    publish(&t.olivia, "northwind", "two").await.data();
    let refused = publish(&t.james, "northwind", "three").await;
    refused.fails(FULL, "project_storage_full");
    assert_eq!(t.james.list(LIBRARY).await.len(), 2);
    let retried = publish(&t.james, "northwind", "one").await;
    assert_eq!(retried.data(), first.data(), "a retry adds nothing");
    create(&t.james, "other").await.data();
    publish(&t.james, "other", "three").await.data();
}

#[tokio::test]
async fn an_owners_projects_share_one_allowance_whoever_publishes() {
    let h = Harness::limited(StorageLimits {
        owner_bytes: two_versions(),
        ..StorageLimits::default()
    });
    let t = team(&h).await;
    create(&t.james, "other").await.data();
    publish(&t.james, "other", "one").await.data();
    publish(&t.olivia, "northwind", "two").await.data();
    for (client, project) in [(&t.olivia, "northwind"), (&t.james, "other")] {
        let refused = publish(client, project, "three").await;
        refused.fails(FULL, "owner_storage_full");
    }
    create(&t.olivia, "own").await.data();
    publish(&t.olivia, "own", "three").await.data();
    t.james.delete("/v1/projects/other").await.data();
    publish(&t.olivia, "northwind", "four").await.data();
}

#[tokio::test]
async fn a_transfer_counts_against_the_next_owner() {
    let h = Harness::limited(StorageLimits {
        projects_per_owner: 1,
        owner_bytes: two_versions(),
        ..StorageLimits::default()
    });
    let t = team(&h).await;
    let transfer = format!("{NORTHWIND}/transfer");
    let to_olivia = json!({"membershipId": t.olivia_membership});
    create(&t.olivia, "own").await.data();
    let refused = t.james.post(&transfer, to_olivia.clone()).await;
    refused.fails(StatusCode::CONFLICT, "project_limit");
    t.olivia.delete("/v1/projects/own").await.data();
    publish(&t.james, "northwind", "one").await.data();
    t.james.post(&transfer, to_olivia).await.data();
    create(&t.james, "next").await.data();
    create(&t.olivia, "another")
        .await
        .fails(StatusCode::CONFLICT, "project_limit");
}

#[tokio::test]
async fn the_total_follows_versions_artifacts_and_projects_that_go_away() {
    let h = Harness::new();
    let t = team(&h).await;
    let total = || number(&h, "SELECT artifact_bytes FROM projects");
    let stored = || {
        number(
            &h,
            "SELECT coalesce(sum(512 + octet_length(bundle) + octet_length(note)), 0) FROM artifact_versions",
        )
    };
    let id = publish(&t.james, "northwind", "one")
        .await
        .str("artifactId");
    let mut next = version("two", 1);
    next["artifactId"] = json!(id);
    next["expectedVersion"] = json!(1);
    next["note"] = json!("Größer");
    t.james.post(LIBRARY, next).await.data();
    publish(&t.olivia, "northwind", "three").await.data();
    assert!(total() > 128 << 10);
    assert_eq!(total(), stored());
    edit(
        &h,
        "DELETE FROM artifact_versions WHERE version = 1 AND artifact_id = (SELECT id FROM artifacts WHERE latest_version = 2)",
    );
    assert_eq!(total(), stored());
    edit(&h, "DELETE FROM artifacts WHERE latest_version = 1");
    assert_eq!((total(), stored() < 3 << 10), (stored(), true));
    edit(&h, "DELETE FROM artifacts");
    assert_eq!((total(), stored()), (0, 0));
}

#[tokio::test]
async fn a_full_service_refuses_new_content_but_nobody_is_locked_out() {
    let h = Harness::limited(StorageLimits {
        service_bytes: 2 << 20,
        ..StorageLimits::default()
    });
    let t = team(&h).await;
    create(&t.olivia, "big").await.data();
    let mut n = 0;
    let refused = loop {
        n += 1;
        let reply = publish(&t.olivia, "big", &format!("v{n}")).await;
        if reply.status != StatusCode::OK {
            break reply;
        }
    };
    refused.fails(FULL, "service_storage_full");
    assert!(n > 10, "{n}");
    let mut issue = 0;
    let refused = loop {
        issue += 1;
        let body = json!({"title":"Task", "description":"x".repeat(40_000), "requestId":format!("i{issue}")});
        let reply = t.james.post(ISSUES, body).await;
        if reply.status != StatusCode::OK {
            break reply;
        }
    };
    refused.fails(FULL, "service_storage_full");
    h.store.sign_in(person("Newcomer")).await.unwrap();
    t.james.get(ISSUES).await.data();
    let member = format!("{NORTHWIND}/members/{}", t.olivia_membership);
    t.james.delete(&member).await.data();
    t.olivia.delete("/v1/projects/big").await.data();
    publish(&t.james, "northwind", "fits").await.data();
}

/// Leaves room for `left` bytes of records in Northwind.
fn fill(h: &Harness, left: i64) {
    let most = (RECORDS - left).to_string();
    h.sql("UPDATE projects SET record_bytes = ?1", &[&most]);
}

async fn writes(t: &Team, artifact: &str) -> Vec<(&'static str, Reply)> {
    let post = |path: &str, body: Value| {
        let path = format!("{NORTHWIND}{path}");
        async move { t.james.post(&path, body).await }
    };
    let on_version = format!("/artifacts/{artifact}/versions/1");
    let source = "branch_012345678901234567890";
    let text = "x".repeat(600);
    let reviewer = &t.olivia_membership;
    vec![
        ("issue", post("/issues", json!({"title":"Task", "requestId":"a"})).await),
        ("comment", post(&format!("{on_version}/comments"), json!({"body":text, "requestId":"b"})).await),
        ("review", post(&format!("{on_version}/reviews"), json!({"reviewerId":reviewer, "note":"", "requestId":"c"})).await),
        ("folder", post("/artifact-folders", json!({"name":"Launch"})).await),
        ("template", post("/bot-templates", json!({"name":"Designer", "instructions":text, "skills":[], "delegation":"ask", "requestId":"d"})).await),
        ("share", post("/shares", json!({"requestId":"e", "sourceId":source, "audience":"project"})).await),
        ("handoff", post("/handoffs", json!({"requestId":"f", "sourceId":"chat", "recipientId":reviewer, "title":"Chat"})).await),
        ("invitation", post("/invitations", device()).await),
        ("knowledge", post("/knowledge/entries", json!({"text":"Ship on Friday", "requestId":"g"})).await),
        ("worker", post("/workers", json!({"requestId":"h", "name":"Studio", "publicId":"studio"})).await),
        ("instructions", t.james.put(&format!("{NORTHWIND}/knowledge/instructions"), json!({"revision":0, "instructions":text})).await),
    ]
}

#[tokio::test]
async fn every_kind_of_project_record_counts_towards_one_limit() {
    let h = Harness::new();
    let t = team(&h).await;
    let artifact = publish(&t.james, "northwind", "one")
        .await
        .str("artifactId");
    fill(&h, 500);
    for (kind, reply) in writes(&t, &artifact).await {
        assert_eq!(reply.body["code"], "project_records_full", "{kind}");
        reply.fails(FULL, "project_records_full");
    }
    fill(&h, 1 << 20);
    for (kind, reply) in writes(&t, &artifact).await {
        assert_eq!(reply.status, StatusCode::OK, "{kind}: {}", reply.body);
    }
}

#[tokio::test]
async fn a_project_without_room_for_records_can_still_be_tidied_up() {
    let h = Harness::new();
    let t = team(&h).await;
    let body = json!({"title":"Task", "description":"long text", "requestId":"a"});
    let issue = t.james.post(ISSUES, body).await.str("id");
    let share =
        json!({"requestId":"s", "sourceId":"branch_012345678901234567890", "audience":"project"});
    let share = t.james.post(&format!("{NORTHWIND}/shares"), share).await;
    let path = format!("{ISSUES}/{issue}");
    fill(&h, 0);
    let longer = json!({"revision":1, "description":"much longer text"});
    t.james
        .patch(&path, longer)
        .await
        .fails(FULL, "project_records_full");
    let done = json!({"revision":1, "status":"done"});
    t.james.patch(&path, done).await.data();
    let comment = json!({"body":"Hi", "requestId":"c"});
    t.olivia
        .post(&format!("{path}/comments"), comment)
        .await
        .fails(FULL, "project_records_full");
    let shorter = json!({"revision":2, "description":""});
    t.james.patch(&path, shorter).await.data();
    let share = format!("{NORTHWIND}/shares/{}", share.str("id"));
    t.james.delete(&share).await.data();
}

#[tokio::test]
async fn an_account_keeps_its_hundred_newest_sessions() {
    let h = Harness::new();
    h.store.sign_in(person("Olivia")).await.unwrap();
    for _ in 0..101 {
        h.store.sign_in(person("James")).await.unwrap();
    }
    let per_person =
        "SELECT count(*) FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.name";
    assert_eq!(number(&h, &format!("{per_person} = 'James'")), 100);
    assert_eq!(number(&h, &format!("{per_person} = 'Olivia'")), 1);
    let oldest = "SELECT min(rowid) FROM sessions WHERE user_id = (SELECT id FROM users WHERE name = 'James')";
    assert_eq!(number(&h, oldest), 3, "the first of James's sessions ended");
}

#[tokio::test]
async fn spent_refresh_tokens_do_not_pile_up() {
    let h = Harness::new();
    let grant = h.store.sign_in(person("James")).await.unwrap();
    edit(
        &h,
        "WITH RECURSIVE n(i) AS (VALUES (1) UNION ALL SELECT i + 1 FROM n WHERE i < 10050)
         INSERT INTO refresh_tokens (digest, session_id, used) SELECT randomblob(32), s.id, 1 FROM n, sessions s",
    );
    let grant = serde_json::to_value(grant).unwrap();
    let token = grant["refreshToken"].as_str().unwrap();
    // The live token is the oldest row here, so it must survive on being unused alone.
    let next = serde_json::to_value(h.store.refresh(token).await.unwrap()).unwrap();
    assert_eq!(number(&h, "SELECT count(*) FROM refresh_tokens"), 10_000);
    let token = next["refreshToken"].as_str().unwrap();
    h.store.refresh(token).await.unwrap();
}
