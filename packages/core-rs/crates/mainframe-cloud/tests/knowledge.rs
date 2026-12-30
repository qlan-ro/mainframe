use axum::http::StatusCode;
use serde_json::{Value, json};

use crate::support::{Harness, NORTHWIND, person, team};

const KNOWLEDGE: &str = "/v1/projects/northwind/knowledge";
const INSTRUCTIONS: &str = "/v1/projects/northwind/knowledge/instructions";
const REVISIONS: &str = "/v1/projects/northwind/knowledge/revisions";
const ENTRIES: &str = "/v1/projects/northwind/knowledge/entries";

fn entry_path(knowledge: &Value, index: usize) -> String {
    let id = knowledge["entries"][index]["id"].as_str().unwrap();
    format!("{ENTRIES}/{id}")
}

fn texts(knowledge: &Value) -> Vec<&str> {
    let entries = knowledge["entries"].as_array().unwrap();
    entries
        .iter()
        .map(|e| e["text"].as_str().unwrap())
        .collect()
}

#[tokio::test]
async fn owner_edits_instructions_against_the_current_revision() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let empty = json!({
        "instructions": "", "revision": 0, "authorId": null, "updatedAt": null, "entries": []
    });
    assert_eq!(t.olivia.get(KNOWLEDGE).await.data(), &empty);
    assert_eq!(t.olivia.list(REVISIONS).await, Vec::<Value>::new());

    let first = json!({"revision": 0, "instructions": "Include the issue number in summaries."});
    let forbidden = t.olivia.put(INSTRUCTIONS, first.clone()).await;
    forbidden.fails(StatusCode::FORBIDDEN, "owner_required");
    let response = t.james.put(INSTRUCTIONS, first.clone()).await;
    let saved = response.data().clone();
    assert_eq!(
        (&saved["revision"], &saved["authorId"]),
        (&json!(1), &json!(t.james_membership))
    );
    assert_eq!(t.olivia.get(KNOWLEDGE).await.data(), &saved);
    let stale = t.james.put(INSTRUCTIONS, first).await;
    stale.fails(StatusCode::CONFLICT, "stale_revision");

    let unchanged =
        json!({"revision": 1, "instructions": " Include the issue number in summaries. "});
    assert_eq!(t.james.put(INSTRUCTIONS, unchanged).await.data(), &saved);
    let second = json!({"revision": 1, "instructions": "Use the issue number."});
    let latest = t.james.put(INSTRUCTIONS, second).await;
    assert_eq!(latest.data()["revision"], 2);

    let history = t.olivia.list(REVISIONS).await;
    let seen: Vec<_> = history
        .iter()
        .map(|r| {
            (
                r["revision"].as_i64().unwrap(),
                r["instructions"].as_str().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        seen,
        [
            (2, "Use the issue number."),
            (1, "Include the issue number in summaries.")
        ]
    );
    assert_eq!(history[1]["updatedAt"], saved["updatedAt"]);
}

#[tokio::test]
async fn shared_entries_are_retry_safe_and_removed_by_author_or_owner() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let navy = json!({"text": "Use navy for all launch buttons.", "requestId": "k1",
        "authorId": t.james_membership});
    let added = t.olivia.post(ENTRIES, navy.clone()).await.data().clone();
    assert_eq!(added["entries"][0]["authorId"], json!(t.olivia_membership));
    assert_eq!(added["revision"], 0, "entries do not change the revision");
    assert_eq!(t.olivia.post(ENTRIES, navy.clone()).await.data(), &added);
    let reused = json!({"text": "Use red.", "requestId": "k1"});
    let reply = t.olivia.post(ENTRIES, reused).await;
    reply.fails(StatusCode::CONFLICT, "request_id_reused");
    let pasted = json!({"text": "James: hi\nOlivia: use navy", "requestId": "k2"});
    let reply = t.olivia.post(ENTRIES, pasted).await;
    reply.fails(StatusCode::BAD_REQUEST, "invalid_request");

    let tone = json!({"text": "Write in a calm tone.", "requestId": "k1"});
    t.james.post(ENTRIES, tone).await.data();
    let fridays = json!({"text": "Ship on Fridays.", "requestId": "k3"});
    let all = t.olivia.post(ENTRIES, fridays).await.data().clone();
    let navy_text = "Use navy for all launch buttons.";
    assert_eq!(
        texts(&all),
        [navy_text, "Write in a calm tone.", "Ship on Fridays."]
    );
    let reply = t.olivia.delete(&entry_path(&all, 1)).await;
    reply.fails(StatusCode::FORBIDDEN, "author_or_owner_required");
    let by_owner = t.james.delete(&entry_path(&all, 2)).await.data().clone();
    assert_eq!(texts(&by_owner), [navy_text, "Write in a calm tone."]);
    let own = entry_path(&all, 0);
    let pruned = t.olivia.delete(&own).await.data().clone();
    assert_eq!(texts(&pruned), ["Write in a calm tone."]);
    assert_eq!(
        t.olivia.delete(&own).await.data(),
        &pruned,
        "a repeat delete is safe"
    );
    assert_eq!(
        t.olivia.post(ENTRIES, navy).await.data(),
        &pruned,
        "a retry never restores"
    );
    let missing = t.james.delete(&format!("{ENTRIES}/nope")).await;
    missing.fails(StatusCode::NOT_FOUND, "entry_not_found");
}

#[tokio::test]
async fn removal_ends_access_and_rejoining_grants_a_new_author_identity() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let navy = json!({"text": "Use navy for all launch buttons.", "requestId": "k1"});
    let shared = t.olivia.post(ENTRIES, navy.clone()).await.data().clone();
    let old_entry = entry_path(&shared, 0);
    let member = format!("{NORTHWIND}/members/{}", t.olivia_membership);
    t.james.delete(&member).await.data();

    t.olivia
        .get(KNOWLEDGE)
        .await
        .fails(StatusCode::NOT_FOUND, "project_not_found");
    let reply = t
        .olivia
        .post(ENTRIES, json!({"text": "x", "requestId": "k9"}))
        .await;
    reply.fails(StatusCode::NOT_FOUND, "project_not_found");
    let kept = t.james.get(KNOWLEDGE).await.data().clone();
    assert_eq!(
        kept["entries"], shared["entries"],
        "attribution is preserved"
    );

    let invitation = t.james.invite().await;
    let rejoined = t.olivia.accept(&invitation).await.str("membershipId");
    assert_eq!(t.olivia.get(KNOWLEDGE).await.data(), &kept);
    let reply = t.olivia.delete(&old_entry).await;
    reply.fails(StatusCode::FORBIDDEN, "author_or_owner_required");
    let again = t.olivia.post(ENTRIES, navy).await.data().clone();
    assert_eq!(again["entries"][1]["authorId"], json!(rejoined));
}

#[tokio::test]
async fn shared_knowledge_stays_within_a_prompt_budget() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let long = |n: usize| json!({"text": "a".repeat(500), "requestId": format!("k{n}")});
    let too_long = json!({"text": "a".repeat(501), "requestId": "over"});
    let reply = t.olivia.post(ENTRIES, too_long).await;
    reply.fails(StatusCode::BAD_REQUEST, "invalid_request");
    for text in ["x".repeat(8_001), "é".repeat(4_001)] {
        let oversized = json!({"revision": 0, "instructions": text});
        let reply = t.james.put(INSTRUCTIONS, oversized).await;
        reply.fails(StatusCode::BAD_REQUEST, "invalid_request");
    }
    let outsider = harness.client(&person("Mallory"));
    for uri in [KNOWLEDGE, REVISIONS] {
        outsider
            .get(uri)
            .await
            .fails(StatusCode::NOT_FOUND, "project_not_found");
    }
    let mut last = Value::Null;
    for n in 0..32 {
        last = t.olivia.post(ENTRIES, long(n)).await.data().clone();
    }
    let reply = t.james.post(ENTRIES, long(32)).await;
    reply.fails(StatusCode::CONFLICT, "knowledge_full");
    t.james.delete(&entry_path(&last, 0)).await.data();
    assert_eq!(
        t.james.post(ENTRIES, long(32)).await.data()["entries"]
            .as_array()
            .unwrap()
            .len(),
        32
    );
}

#[tokio::test]
async fn version_two_database_gains_empty_knowledge_after_upgrade() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cloud.db");
    let conn = rusqlite::Connection::open(&path).unwrap();
    conn.execute_batch(include_str!("../src/schema.sql"))
        .unwrap();
    conn.execute_batch(include_str!("../src/artifacts/schema.sql"))
        .unwrap();
    conn.execute_batch(
        "
        INSERT INTO users VALUES ('u','idp|james','james@example.test','James','2026-01-01');
        INSERT INTO projects VALUES ('northwind','Northwind','2026-01-01');
        INSERT INTO memberships VALUES ('m','northwind','u','owner','2026-01-01',NULL);
        PRAGMA user_version=2;
    ",
    )
    .unwrap();
    drop(conn);
    let store = mainframe_cloud::CloudStore::open(&path).unwrap();
    let harness = Harness { dir, store };
    let james = harness.client(&person("James"));
    assert_eq!(james.get(KNOWLEDGE).await.data()["revision"], 0);
    let edit = json!({"revision": 0, "instructions": "Be brief."});
    assert_eq!(james.put(INSTRUCTIONS, edit).await.data()["authorId"], "m");
}

#[tokio::test]
async fn knowledge_counts_bytes_and_a_longer_text_from_before_still_loads() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let wide = |n: usize| json!({"text": "字".repeat(500), "requestId": format!("w{n}")});
    for n in 0..10 {
        t.olivia.post(ENTRIES, wide(n)).await.data();
    }
    let reply = t.olivia.post(ENTRIES, wide(10)).await;
    reply.fails(StatusCode::CONFLICT, "knowledge_full");

    let short = json!({"revision": 0, "instructions": "Short"});
    t.james.put(INSTRUCTIONS, short).await.data();
    let before = "字".repeat(8_000);
    harness.sql(
        "UPDATE knowledge_revisions SET instructions = ?1",
        &[&before],
    );
    let loaded = t.olivia.get(KNOWLEDGE).await;
    assert_eq!(loaded.data()["instructions"], json!(before));
}

#[tokio::test]
async fn only_the_owner_can_rename_and_only_author_or_owner_can_edit_current_notes() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let rename = json!({"name":"New name"});
    t.olivia
        .put(NORTHWIND, rename.clone())
        .await
        .fails(StatusCode::FORBIDDEN, "owner_required");
    assert_eq!(
        t.james.put(NORTHWIND, rename).await.data()["name"],
        "New name"
    );
    let created = t
        .james
        .post(ENTRIES, json!({"requestId":"note","text":"old"}))
        .await;
    let path = entry_path(created.data(), 0);
    let edit = json!({"previous":"old","text":"new"});
    t.olivia
        .put(&path, edit.clone())
        .await
        .fails(StatusCode::FORBIDDEN, "author_or_owner_required");
    assert_eq!(
        texts(t.james.put(&path, edit.clone()).await.data()),
        ["new"]
    );
    t.james
        .put(&path, edit)
        .await
        .fails(StatusCode::CONFLICT, "stale_entry");
}
