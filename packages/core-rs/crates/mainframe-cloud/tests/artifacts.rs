mod discussion;
mod validation;

use axum::http::StatusCode;
use serde_json::{Value, json};

use crate::support::{Harness, NORTHWIND, person, team};

const FOLDERS: &str = "/v1/projects/northwind/artifact-folders";
const LIBRARY: &str = "/v1/projects/northwind/artifacts";

fn publish(request: &str) -> Value {
    json!({
        "requestId": request, "expectedVersion": 0, "note": "Initial publication",
        "bundle": {"title": "Launch brief", "entrypoint":"index.html", "files":[
            {"path":"index.html", "contentBase64":"PGgxPkE8L2gxPg=="},
            {"path":"img/a.bin", "contentBase64":"AP8="}
        ]}
    })
}

fn update(id: &str, request: &str, version: i64, data: &str) -> Value {
    let mut body = publish(request);
    body["artifactId"] = json!(id);
    body["expectedVersion"] = json!(version);
    body["bundle"]["files"] = json!([{"path":"index.html", "contentBase64":data}]);
    body
}

#[tokio::test]
async fn overwrite_checks_the_confirmed_version_and_preserves_every_bundle() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let first = t.james.post(LIBRARY, publish("one")).await;
    let id = first.str("artifactId");
    let path = format!("{LIBRARY}/{id}");
    let v2 = update(&id, "two", 1, "Yg==");
    let second = t.james.post(LIBRARY, v2.clone()).await;
    assert_eq!(second.data()["version"], 2);
    let mut draft = update(&id, "three", 1, "Yw==");
    for overwrite in [false, true] {
        draft["overwrite"] = json!(overwrite);
        t.olivia
            .post(LIBRARY, draft.clone())
            .await
            .fails(StatusCode::CONFLICT, "version_conflict");
    }
    draft["expectedVersion"] = json!(2);
    let third = t.olivia.post(LIBRARY, draft.clone()).await;
    assert_eq!(third.data()["authorId"], t.olivia_membership);
    assert_eq!(third.data()["version"], 3);
    assert_eq!(
        t.james.post(LIBRARY, v2.clone()).await.data(),
        second.data()
    );
    assert_eq!(t.james.get(&path).await.data()["bundle"], draft["bundle"]);
    let history = t.olivia.list(&format!("{path}/versions")).await;
    assert_eq!(
        json!(history),
        json!([third.data(), second.data(), first.data()])
    );
    for (n, body) in [(1, publish("one")), (2, v2), (3, draft)] {
        let saved = t.olivia.get(&format!("{path}/versions/{n}")).await;
        assert_eq!(saved.data()["bundle"], body["bundle"]);
    }
}

#[tokio::test]
async fn folders_and_title_search_are_shared_across_the_project() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let folder = t.olivia.post(FOLDERS, json!({"name":"Launch"})).await;
    assert_eq!(json!(t.james.list(FOLDERS).await), json!([folder.data()]));
    t.james
        .post(FOLDERS, json!({"name":" Launch "}))
        .await
        .fails(StatusCode::CONFLICT, "folder_exists");
    let mut body = publish("create");
    body["folderId"] = folder.data()["id"].clone();
    let version = t.james.post(LIBRARY, body.clone()).await;
    let path = format!("{LIBRARY}/{}", version.str("artifactId"));
    assert_eq!(
        t.olivia.list(&format!("{LIBRARY}?q=LAUNCH%20brief")).await[0]["folderId"],
        folder.data()["id"]
    );
    let edit = json!({"title":"Roadmap", "folderId":null});
    let renamed = t.olivia.patch(&path, edit).await;
    assert_eq!(renamed.data()["folderId"], Value::Null);
    assert_eq!(renamed.data()["title"], "Roadmap");
    assert!(
        t.james
            .list(&format!("{LIBRARY}?q=launch"))
            .await
            .is_empty()
    );
    assert!(
        t.james
            .list(&format!("{LIBRARY}?folderId={}", folder.str("id")))
            .await
            .is_empty()
    );
    assert_eq!(t.james.post(LIBRARY, body).await.data(), version.data());
    assert_eq!(t.james.get(&path).await.data()["artifact"], *renamed.data());
    assert_eq!(
        t.james.get(&path).await.data()["bundle"]["title"],
        "Launch brief"
    );
}

#[tokio::test]
async fn archiving_preserves_fixed_links_after_restart() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let version = t.james.post(LIBRARY, publish("one")).await;
    let path = format!("{LIBRARY}/{}", version.str("artifactId"));
    t.james.patch(&path, json!({"archived":true})).await.data();
    let next = update(&version.str("artifactId"), "next", 1, "YQ==");
    t.olivia
        .post(LIBRARY, next)
        .await
        .fails(StatusCode::CONFLICT, "artifact_archived");
    assert!(t.olivia.list(LIBRARY).await.is_empty());
    assert_eq!(
        t.olivia.list(&format!("{LIBRARY}?archived=true")).await[0]["title"],
        "Launch brief"
    );
    drop(t);
    let reopened = harness.reopen();
    let reader = reopened.client(&person("Olivia"));
    let fixed = reader.get(&format!("{path}/versions/1")).await;
    assert_eq!(fixed.data()["bundle"]["title"], "Launch brief");
    assert_eq!(fixed.data(), reader.get(&path).await.data());
    assert_eq!(
        reader.patch(&path, json!({"archived":false})).await.data()["archived"],
        false
    );
}

#[tokio::test]
async fn competing_writers_cannot_claim_the_same_version() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let id = t
        .james
        .post(LIBRARY, publish("one"))
        .await
        .str("artifactId");
    let (a, b) = tokio::join!(
        t.james.post(LIBRARY, update(&id, "same", 1, "YQ==")),
        t.olivia.post(LIBRARY, update(&id, "same", 1, "Yg==")),
    );
    let (winner, loser) = if a.status == StatusCode::OK {
        (a, b)
    } else {
        (b, a)
    };
    loser.fails(StatusCode::CONFLICT, "version_conflict");
    assert_eq!(winner.data()["version"], 2);
    assert_eq!(
        t.olivia.get(&format!("{LIBRARY}/{id}")).await.data()["version"],
        *winner.data()
    );
}

#[tokio::test]
async fn revoked_members_lose_search_fixed_links_and_retries_before_rejoining() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let version = t.olivia.post(LIBRARY, publish("one")).await;
    let path = format!("{LIBRARY}/{}/versions/1", version.str("artifactId"));
    harness
        .anonymous()
        .get(&path)
        .await
        .fails(StatusCode::UNAUTHORIZED, "unauthenticated");
    t.james
        .delete(&format!("{NORTHWIND}/members/{}", t.olivia_membership))
        .await
        .data();
    for uri in [LIBRARY, &path, FOLDERS, &format!("{LIBRARY}/reviews")] {
        t.olivia
            .get(uri)
            .await
            .fails(StatusCode::NOT_FOUND, "project_not_found");
    }
    t.olivia
        .post(LIBRARY, publish("one"))
        .await
        .fails(StatusCode::NOT_FOUND, "project_not_found");
    let invite = t.james.invite("olivia@example.test").await;
    let joined = t.olivia.accept(&invite).await;
    assert_ne!(joined.str("membershipId"), t.olivia_membership);
    assert_eq!(
        t.olivia.get(&path).await.data()["version"]["authorId"],
        t.olivia_membership
    );
}

#[tokio::test]
async fn version_one_database_keeps_members_and_issues_after_upgrade() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cloud.db");
    let conn = rusqlite::Connection::open(&path).unwrap();
    conn.execute_batch(include_str!("../src/schema.sql"))
        .unwrap();
    conn.execute_batch("
        INSERT INTO users VALUES ('u','idp|james','james@example.test','James','2026-01-01');
        INSERT INTO projects VALUES ('northwind','Northwind','2026-01-01');
        INSERT INTO memberships VALUES ('m','northwind','u','owner','2026-01-01',NULL);
        INSERT INTO issues VALUES ('i','northwind','Brief','','open','m',NULL,1,'r','2026-01-01','2026-01-01');
        PRAGMA user_version=1;
    ").unwrap();
    drop(conn);
    let store = mainframe_cloud::CloudStore::open(&path).unwrap();
    let harness = Harness { dir, store };
    let james = harness.client(&person("James"));
    assert_eq!(
        james.list(crate::support::ISSUES).await[0]["title"],
        "Brief"
    );
    assert_eq!(
        james.post(LIBRARY, publish("new")).await.data()["authorId"],
        "m"
    );
}
