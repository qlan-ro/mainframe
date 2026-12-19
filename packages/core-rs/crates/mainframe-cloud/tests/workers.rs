mod access;
mod project_wide;
mod registry;

use axum::http::StatusCode;
use serde_json::{Value, json};

use crate::support::{Client, Harness, Reply, person, team};

pub(crate) const WORKERS: &str = "/v1/projects/northwind/workers";
const SHARES: &str = "/v1/projects/northwind/shares";

pub(crate) fn registration() -> Value {
    json!({"requestId":"studio", "name":"Studio Server", "publicId":"studio_01"})
}

fn share(worker: &str) -> Value {
    json!({"requestId":"share", "sourceId":"branch_8kf5Mavp9LWgkT-Hw4J_e",
        "workerId":worker, "audience":"project"})
}

pub(crate) async fn grant(
    owner: &Client,
    worker: &str,
    member: &str,
    revision: i64,
    granted: bool,
) -> Reply {
    let path = format!("{WORKERS}/{worker}/grants/{member}");
    owner
        .put(
            &path,
            json!({"revision":revision, "granted":granted,
        "requestId":format!("edit-{member}-{revision}-{granted}")}),
        )
        .await
}

#[tokio::test]
async fn restoring_access_keeps_the_workspace_but_never_reopens_a_project_link() {
    let h = Harness::new();
    let t = team(&h).await;
    let worker = t.james.post(WORKERS, registration()).await.str("id");
    let id = &t.olivia_membership;
    let link = t.james.post(SHARES, share(&worker)).await.str("id");
    let path = format!("{SHARES}/{link}");
    assert!(t.olivia.list(SHARES).await.is_empty());
    t.olivia
        .get(&path)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    grant(&t.james, &worker, id, 1, true).await.data();
    let workspace = t.olivia.list(WORKERS).await[0]["workspaceId"].clone();
    assert!(workspace.is_string());
    assert_eq!(t.olivia.get(&path).await.str("workerId"), worker);
    let sam = h.client(&person("Sam"));
    let other = sam
        .accept(&t.james.invite("sam@example.test").await)
        .await
        .str("membershipId");
    grant(&t.james, &worker, &other, 2, true).await.data();
    grant(&t.james, &worker, id, 3, false).await.data();
    assert!(t.olivia.list(WORKERS).await.is_empty());
    grant(&t.james, &worker, id, 4, true).await.data();
    drop((t, sam));
    let h = h.reopen();
    let olivia = h.client(&person("Olivia"));
    assert_eq!(olivia.list(WORKERS).await[0]["workspaceId"], workspace);
    assert!(olivia.list(SHARES).await.is_empty());
    olivia
        .get(&path)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    h.client(&person("Sam")).get(&path).await.data();
}

fn selected(worker: &str, members: &[&str]) -> Value {
    let mut input = share(worker);
    input["audience"] = json!("selected");
    input["membershipIds"] = json!(members);
    input
}

#[tokio::test]
async fn selected_shares_require_both_grants_and_a_new_link_after_restoration() {
    let h = Harness::new();
    let t = team(&h).await;
    let worker = t.james.post(WORKERS, registration()).await.str("id");
    let id = &t.olivia_membership;
    let input = selected(&worker, &[id]);
    t.olivia
        .post(SHARES, share(&worker))
        .await
        .fails(StatusCode::NOT_FOUND, "worker_not_found");
    t.james
        .post(SHARES, input.clone())
        .await
        .fails(StatusCode::BAD_REQUEST, "worker_access_required");
    grant(&t.james, &worker, id, 1, true).await.data();
    let link = t.james.post(SHARES, input.clone()).await.str("id");
    let path = format!("{SHARES}/{link}");
    t.olivia.get(&path).await.data();
    grant(&t.james, &worker, id, 2, false).await.data();
    grant(&t.james, &worker, id, 3, true).await.data();
    t.olivia
        .get(&path)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    t.james
        .post(SHARES, input.clone())
        .await
        .fails(StatusCode::CONFLICT, "share_revoked");
    let mut fresh = input;
    fresh["requestId"] = json!("new-share");
    let new = t.james.post(SHARES, fresh).await.str("id");
    assert_ne!(link, new);
    assert_eq!(t.olivia.list(SHARES).await[0]["id"], new);
}

#[tokio::test]
async fn removing_one_selected_viewer_keeps_others_and_prevents_readding_to_the_old_link() {
    let h = Harness::new();
    let t = team(&h).await;
    let worker = t.james.post(WORKERS, registration()).await.str("id");
    let id = &t.olivia_membership;
    let sam = h.client(&person("Sam"));
    let other = sam
        .accept(&t.james.invite("sam@example.test").await)
        .await
        .str("membershipId");
    grant(&t.james, &worker, id, 1, true).await.data();
    grant(&t.james, &worker, &other, 2, true).await.data();
    let input = selected(&worker, &[id, &other]);
    let link = t.james.post(SHARES, input).await.str("id");
    let path = format!("{SHARES}/{link}");
    grant(&t.james, &worker, id, 3, false).await.data();
    grant(&t.james, &worker, id, 4, true).await.data();
    let current = t.james.get(&path).await;
    assert_eq!(current.data()["membershipIds"], json!([other]));
    assert_eq!(current.data()["revision"], 2);
    let stale = json!({"revision":2, "audience":"selected", "membershipIds":[id]});
    t.james
        .patch(&path, stale)
        .await
        .fails(StatusCode::BAD_REQUEST, "worker_access_required");
    sam.get(&path).await.data();
    t.james
        .patch(&path, json!({"revision":2, "audience":"project"}))
        .await
        .data();
    assert!(t.olivia.list(SHARES).await.is_empty());
    sam.get(&path).await.data();
}

#[tokio::test]
async fn revoking_the_source_permanently_closes_only_its_worker_shares() {
    let h = Harness::new();
    let t = team(&h).await;
    let worker = t.james.post(WORKERS, registration()).await.str("id");
    let id = &t.olivia_membership;
    grant(&t.james, &worker, id, 1, true).await.data();
    let old = t.olivia.post(SHARES, share(&worker)).await.str("id");
    let path = format!("{SHARES}/{old}");
    t.james.get(&path).await.data();
    let mut personal = share(&worker);
    personal.as_object_mut().unwrap().remove("workerId");
    t.olivia
        .post(SHARES, personal.clone())
        .await
        .fails(StatusCode::CONFLICT, "request_id_reused");
    personal["requestId"] = json!("personal");
    personal["sourceId"] = json!("branch_NbEkD1IRGwPs_7t8haZm3");
    let live = t.olivia.post(SHARES, personal).await;
    grant(&t.james, &worker, id, 2, false).await.data();
    t.james
        .get(&path)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    grant(&t.james, &worker, id, 3, true).await.data();
    t.olivia
        .post(SHARES, share(&worker))
        .await
        .fails(StatusCode::CONFLICT, "share_revoked");
    assert_eq!(t.james.list(SHARES).await, [live.data().clone()]);
}

#[tokio::test]
async fn retirement_is_terminal_even_after_registration_retry() {
    let h = Harness::new();
    let t = team(&h).await;
    let worker = t.james.post(WORKERS, registration()).await.str("id");
    let id = &t.olivia_membership;
    grant(&t.james, &worker, id, 1, true).await.data();
    t.james.post(SHARES, share(&worker)).await.data();
    let path = format!("{WORKERS}/{worker}/retire");
    let input = json!({"revision":2,"requestId":"end"});
    let retired = t.james.post(&path, input.clone()).await;
    assert!(retired.data()["retiredAt"].is_string());
    assert_eq!(retired.data()["workspaceId"], json!(null));
    assert_eq!(retired.data()["grantedMembershipIds"], json!([]));
    assert_eq!(t.james.post(&path, input).await.data(), retired.data());
    assert_eq!(
        t.james.post(WORKERS, registration()).await.data(),
        retired.data()
    );
    grant(&t.james, &worker, id, 3, true)
        .await
        .fails(StatusCode::CONFLICT, "worker_retired");
    let mut duplicate = registration();
    duplicate["requestId"] = json!("second");
    t.james
        .post(WORKERS, duplicate)
        .await
        .fails(StatusCode::CONFLICT, "worker_exists");
    assert!(t.olivia.list(WORKERS).await.is_empty());
    assert!(t.olivia.list(SHARES).await.is_empty());
    assert!(t.james.list(SHARES).await.is_empty());
    t.james.delete(crate::support::NORTHWIND).await.data();
}
