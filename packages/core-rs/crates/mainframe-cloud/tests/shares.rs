mod signals;
mod titles;
mod validation;

use axum::http::StatusCode;
use serde_json::{Value, json};

use crate::support::{Harness, NORTHWIND, person, team};

const SHARES: &str = "/v1/projects/northwind/shares";
const SOURCE: &str = "branch_8kf5Mavp9LWgkT-Hw4J_e";

fn grant() -> Value {
    json!({"requestId":"first", "sourceId":SOURCE, "audience":"project"})
}

fn selected(recipients: &[&str]) -> Value {
    json!({"requestId":"selected", "sourceId":SOURCE,
           "audience":"selected", "membershipIds":recipients})
}

#[tokio::test]
async fn only_the_author_sees_the_selection_and_each_viewer_gets_their_live_id() {
    let h = Harness::new();
    let t = team(&h).await;
    let sam = h.client(&person("Sam"));
    let sam_id = sam
        .accept(&t.james.invite().await)
        .await
        .str("membershipId");
    let input = selected(&[&sam_id, &t.james_membership]);
    let created = t.olivia.post(SHARES, input.clone()).await;
    let id = created.str("id");
    let path = format!("{SHARES}/{id}");
    let visible = json!({
        "id":id, "projectId":"northwind", "ownerId":t.olivia_membership,
        "revision":1, "sourceId":SOURCE, "createdAt":created.str("createdAt"), "audience":"selected"
    });
    let mut owned = visible.clone();
    owned["membershipIds"] = input["membershipIds"].clone();
    assert_eq!(created.data(), &owned);
    assert_eq!(t.olivia.list(SHARES).await, std::slice::from_ref(&owned));
    owned["viewerMembershipId"] = json!(t.olivia_membership);
    assert_eq!(t.olivia.get(&path).await.data(), &owned);
    for (viewer, membership) in [(&t.james, &t.james_membership), (&sam, &sam_id)] {
        assert_eq!(viewer.list(SHARES).await, std::slice::from_ref(&visible));
        let mut detail = visible.clone();
        detail["viewerMembershipId"] = json!(membership);
        assert_eq!(viewer.get(&path).await.data(), &detail);
    }
    t.james
        .patch(&path, json!({"revision":1,"audience":"project"}))
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    t.james
        .delete(&path)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    h.anonymous()
        .get(&path)
        .await
        .fails(StatusCode::UNAUTHORIZED, "unauthenticated");
}

#[tokio::test]
async fn rejoining_restores_project_access_but_not_selection() {
    let h = Harness::new();
    let t = team(&h).await;
    let personal = t
        .james
        .post(SHARES, selected(&[&t.olivia_membership]))
        .await;
    let mut other = grant();
    other["sourceId"] = json!("branch_NbEkD1IRGwPs_7t8haZm3");
    let public = t.james.post(SHARES, other).await;
    let selected_path = format!("{SHARES}/{}", personal.str("id"));
    let project_path = format!("{SHARES}/{}", public.str("id"));
    assert_eq!(t.olivia.list(SHARES).await.len(), 2);
    t.james
        .delete(&format!("{NORTHWIND}/members/{}", t.olivia_membership))
        .await
        .data();
    t.olivia
        .get(&project_path)
        .await
        .fails(StatusCode::NOT_FOUND, "project_not_found");
    assert_eq!(
        t.james.get(&selected_path).await.data()["membershipIds"],
        json!([])
    );
    let invitation = t.james.invite().await;
    let fresh = t.olivia.accept(&invitation).await.str("membershipId");
    assert_ne!(fresh, t.olivia_membership);
    assert_eq!(
        t.olivia.get(&project_path).await.data()["viewerMembershipId"],
        fresh
    );
    assert_eq!(
        t.olivia.list(SHARES).await,
        std::slice::from_ref(public.data())
    );
    t.olivia
        .get(&selected_path)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    t.james
        .patch(
            &selected_path,
            json!({"revision":1,"audience":"selected","membershipIds":[t.olivia_membership]}),
        )
        .await
        .fails(StatusCode::BAD_REQUEST, "invalid_recipient");
}

#[tokio::test]
async fn author_departure_ends_a_share_even_after_rejoining() {
    let h = Harness::new();
    let t = team(&h).await;
    let outgoing = t.olivia.post(SHARES, grant()).await;
    let path = format!("{SHARES}/{}", outgoing.str("id"));
    t.james.get(&path).await.data();
    t.olivia
        .delete(&format!("{NORTHWIND}/members/{}", t.olivia_membership))
        .await
        .data();
    t.james
        .get(&path)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    t.olivia.accept(&t.james.invite().await).await.data();
    assert!(t.james.list(SHARES).await.is_empty());
    t.olivia
        .delete(&path)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    let new = t.olivia.post(SHARES, grant()).await;
    let project_path = format!("{SHARES}/{}", new.str("id"));
    assert_ne!(new.str("id"), outgoing.str("id"));
    t.james.delete(NORTHWIND).await.data();
    t.james
        .get(&project_path)
        .await
        .fails(StatusCode::NOT_FOUND, "project_not_found");
}

#[tokio::test]
async fn reconnect_and_retry_respect_the_latest_audience_and_revocation() {
    let h = Harness::new();
    let t = team(&h).await;
    let sam = h.client(&person("Sam"));
    let sam_id = sam
        .accept(&t.james.invite().await)
        .await
        .str("membershipId");
    let created = t.james.post(SHARES, grant()).await;
    let path = format!("{SHARES}/{}", created.str("id"));
    t.olivia.get(&path).await.data();
    let edit = json!({"revision":1, "audience":"selected","membershipIds":[sam_id]});
    let changed = t.james.patch(&path, edit).await;
    assert_eq!(changed.data()["revision"], 2);
    t.james
        .patch(&path, json!({"revision":1,"audience":"project"}))
        .await
        .fails(StatusCode::CONFLICT, "stale_revision");
    drop((t, sam));
    let h = h.reopen();
    let james = h.client(&person("James"));
    let olivia = h.client(&person("Olivia"));
    assert_eq!(james.post(SHARES, grant()).await.data(), changed.data());
    assert!(olivia.list(SHARES).await.is_empty());
    olivia
        .get(&path)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    let wide = james
        .patch(&path, json!({"revision":2,"audience":"project"}))
        .await;
    assert!(wide.data().get("membershipIds").is_none());
    assert_eq!(olivia.get(&path).await.data()["revision"], 3);
    james.delete(&path).await.data();
    assert!(james.list(SHARES).await.is_empty());
    james
        .post(SHARES, grant())
        .await
        .fails(StatusCode::CONFLICT, "share_revoked");
    let new = james.post(SHARES, selected(&[&sam_id])).await;
    assert_ne!(new.str("id"), created.str("id"));
    h.client(&person("Sam"))
        .get(&path)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
}

#[tokio::test]
async fn creation_is_unique_per_author_and_source_and_scoped_to_one_project() {
    let h = Harness::new();
    let t = team(&h).await;
    let (a, b) = tokio::join!(t.james.post(SHARES, grant()), t.james.post(SHARES, grant()));
    assert_eq!(a.data(), b.data());
    t.james
        .post(SHARES, selected(&[&t.olivia_membership]))
        .await
        .fails(StatusCode::CONFLICT, "already_shared");
    let mut different = grant();
    different["sourceId"] = json!("branch_NbEkD1IRGwPs_7t8haZm3");
    t.james
        .post(SHARES, different)
        .await
        .fails(StatusCode::CONFLICT, "request_id_reused");
    let other = t.olivia.post(SHARES, grant()).await;
    assert_ne!(other.str("id"), a.str("id"));
    let third = t
        .james
        .post("/v1/projects", json!({"id":"third","name":"Third"}))
        .await;
    let path = format!("/v1/projects/third/shares/{}", a.str("id"));
    t.james
        .get(&path)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    t.james
        .delete(&path)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    let change = json!({"revision":1,"audience":"selected",
        "membershipIds":[t.olivia_membership,third.str("membershipId")]});
    let original = format!("{SHARES}/{}", a.str("id"));
    t.james
        .patch(&original, change)
        .await
        .fails(StatusCode::BAD_REQUEST, "invalid_recipient");
    assert_eq!(t.olivia.get(&original).await.data()["revision"], 1);
    h.client(&person("Sam"))
        .post(SHARES, grant())
        .await
        .fails(StatusCode::NOT_FOUND, "project_not_found");
}

#[tokio::test]
async fn changing_the_audience_again_and_again_leaves_one_notice_for_each_teammate() {
    let h = Harness::new();
    let t = team(&h).await;
    let sam = h.client(&person("Sam"));
    let sam_id = sam
        .accept(&t.james.invite().await)
        .await
        .str("membershipId");
    let share = format!("{SHARES}/{}", t.james.post(SHARES, grant()).await.str("id"));
    for revision in 1..=20 {
        let only = [&t.olivia_membership, &sam_id][revision % 2];
        let next = json!({"revision":revision, "audience":"selected", "membershipIds":[only]});
        t.james.patch(&share, next).await.data();
    }
    let db = rusqlite::Connection::open(h.db_path()).unwrap();
    let count = db.query_row("SELECT count(*) FROM notices", [], |row| row.get(0));
    assert_eq!(count, Ok(2));
    let news = t.olivia.get("/v1/workspace?since=0").await;
    let [notice] = news.data()["notices"].as_array().unwrap().as_slice() else {
        panic!("{}", news.body)
    };
    assert_eq!(notice["id"], news.data()["noticesCursor"], "the latest one");
}

#[tokio::test]
async fn version_two_members_can_share_after_upgrade() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cloud.db");
    let db = rusqlite::Connection::open(&path).unwrap();
    db.execute_batch(include_str!("../src/schema.sql")).unwrap();
    db.execute_batch(include_str!("../src/artifacts/schema.sql"))
        .unwrap();
    db.execute_batch(
        "
        INSERT INTO users VALUES ('u','idp|james','james@example.test','James','2026-01-01');
        INSERT INTO projects VALUES ('northwind','Northwind','2026-01-01');
        INSERT INTO memberships VALUES ('m','northwind','u','owner','2026-01-01',NULL);
        PRAGMA user_version=2;
    ",
    )
    .unwrap();
    drop(db);
    let store = mainframe_cloud::CloudStore::open(&path).unwrap();
    let h = Harness { dir, store };
    let james = h.client(&person("James"));
    assert_eq!(james.post(SHARES, grant()).await.str("ownerId"), "m");
}
