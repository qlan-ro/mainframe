use std::time::Duration;

use axum::http::StatusCode;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::{DateTime, Utc};
use serde_json::{Value, json};

use super::{WORKERS, grant, registration};
use crate::support::{Client, Harness, NORTHWIND, team};

const CHECK: &str = "/v1/worker-access/check";

fn access(worker: &str) -> String {
    format!("{WORKERS}/{worker}/access")
}

async fn issue(member: &Client, worker: &str) -> Value {
    let reply = member.post(&access(worker), json!({})).await;
    json!({"projectId":"northwind", "workerId":worker,
           "workspaceId":reply.str("workspaceId"), "ticket":reply.str("ticket")})
}

async fn check(worker: &Client, input: &Value, active: bool) {
    let reply = worker.post(CHECK, input.clone()).await;
    assert_eq!(reply.status, StatusCode::OK);
    assert_eq!(reply.body, json!({"data":{"active":active}}));
}

#[tokio::test]
async fn restore_never_revives_a_ticket_even_without_checks_during_revocation() {
    let h = Harness::new();
    let t = team(&h).await;
    let callback = h.anonymous();
    let worker = t.james.post(WORKERS, registration()).await.str("id");
    let owner = issue(&t.james, &worker).await;
    let id = &t.olivia_membership;
    grant(&t.james, &worker, id, 1, true).await.data();
    let old = issue(&t.olivia, &worker).await;
    check(&callback, &old, true).await;
    grant(&t.james, &worker, id, 2, false).await.data();
    t.olivia
        .post(&access(&worker), json!({}))
        .await
        .fails(StatusCode::NOT_FOUND, "worker_not_found");
    grant(&t.james, &worker, id, 3, true).await.data();
    check(&callback, &old, false).await;
    check(&callback, &owner, true).await;
    let fresh = issue(&t.olivia, &worker).await;
    assert_eq!(fresh["workspaceId"], old["workspaceId"]);
    check(&callback, &fresh, true).await;
}

#[tokio::test(start_paused = true)]
async fn five_minute_tickets_never_slide_on_use() {
    let h = Harness::new();
    let t = team(&h).await;
    let callback = h.anonymous();
    let worker = t.james.post(WORKERS, registration()).await;
    let id = worker.str("id");
    let before = Utc::now().timestamp_millis();
    let reply = t.james.post(&access(&id), json!({})).await;
    let expires = DateTime::parse_from_rfc3339(&reply.str("expiresAt")).unwrap();
    assert!(
        (before..=Utc::now().timestamp_millis()).contains(&(expires.timestamp_millis() - 300_000))
    );
    assert_eq!(reply.data().as_object().unwrap().len(), 3);
    assert_eq!(reply.str("workspaceId"), worker.str("workspaceId"));
    assert_eq!(
        URL_SAFE_NO_PAD.decode(reply.str("ticket")).unwrap().len(),
        32
    );
    let input = json!({"projectId":"northwind","workerId":id,
        "workspaceId":reply.str("workspaceId"),"ticket":reply.str("ticket")});
    tokio::time::advance(Duration::from_secs(299)).await;
    check(&callback, &input, true).await;
    tokio::time::advance(Duration::from_secs(1)).await;
    check(&callback, &input, false).await;
}

#[tokio::test]
async fn only_the_verified_members_own_workspace_can_be_authorized() {
    let h = Harness::new();
    let t = team(&h).await;
    let callback = h.anonymous();
    let worker = t.james.post(WORKERS, registration()).await;
    let id = worker.str("id");
    let path = access(&id);
    callback
        .post(&path, json!({}))
        .await
        .fails(StatusCode::UNAUTHORIZED, "unauthenticated");
    grant(&t.james, &id, &t.olivia_membership, 1, true)
        .await
        .data();
    let owner_workspace = worker.str("workspaceId");
    t.olivia
        .post(&path, json!({"workspaceId":owner_workspace}))
        .await
        .fails(StatusCode::UNPROCESSABLE_ENTITY, "invalid_body");
    let input = issue(&t.olivia, &id).await;
    assert_ne!(input["workspaceId"], owner_workspace);
    for field in ["projectId", "workerId", "workspaceId", "ticket"] {
        let mut wrong = input.clone();
        wrong[field] = json!(owner_workspace);
        check(&callback, &wrong, false).await;
    }
    check(&callback, &input, true).await;
    grant(&t.james, &id, &t.james_membership, 2, false)
        .await
        .data();
    t.james
        .post(&path, json!({}))
        .await
        .fails(StatusCode::NOT_FOUND, "worker_not_found");
    t.james
        .delete(&format!("{NORTHWIND}/members/{}", t.olivia_membership))
        .await
        .data();
    check(&callback, &input, false).await;
}

#[tokio::test]
async fn releasing_one_ticket_leaves_other_devices_connected_until_retirement() {
    let h = Harness::new();
    let t = team(&h).await;
    let callback = h.anonymous();
    let id = t.james.post(WORKERS, registration()).await.str("id");
    let first = issue(&t.james, &id).await;
    let second = issue(&t.james, &id).await;
    let path = format!("{}/release", access(&id));
    let release = json!({"ticket":first["ticket"]});
    t.olivia.post(&path, release.clone()).await.data();
    check(&callback, &first, true).await;
    for _ in 0..2 {
        assert_eq!(
            t.james.post(&path, release.clone()).await.data(),
            &Value::Null
        );
    }
    check(&callback, &first, false).await;
    check(&callback, &second, true).await;
    t.james
        .post(
            &format!("{WORKERS}/{id}/retire"),
            json!({"revision":1,"requestId":"end"}),
        )
        .await
        .data();
    check(&callback, &second, false).await;
}

#[tokio::test(start_paused = true)]
async fn capacity_is_reclaimed_after_expiry_and_restart_forgets_tickets() {
    let h = Harness::new();
    let t = team(&h).await;
    let id = t.james.post(WORKERS, registration()).await.str("id");
    for _ in 0..32 {
        issue(&t.james, &id).await;
    }
    t.james
        .post(&access(&id), json!({}))
        .await
        .fails(StatusCode::TOO_MANY_REQUESTS, "ticket_limit");
    tokio::time::advance(Duration::from_secs(300)).await;
    let fresh = issue(&t.james, &id).await;
    check(&h.anonymous(), &fresh, true).await;
    drop(t);
    check(&h.reopen().anonymous(), &fresh, false).await;
}

#[tokio::test]
async fn revoked_tickets_do_not_consume_the_restored_workspaces_capacity() {
    let h = Harness::new();
    let t = team(&h).await;
    let id = t.james.post(WORKERS, registration()).await.str("id");
    for _ in 0..32 {
        issue(&t.james, &id).await;
    }
    let member = &t.james_membership;
    grant(&t.james, &id, member, 1, false).await.data();
    grant(&t.james, &id, member, 2, true).await.data();
    let fresh = issue(&t.james, &id).await;
    check(&h.anonymous(), &fresh, true).await;
}

#[tokio::test]
async fn queue_grants_survive_disconnects_but_change_on_revocation_and_restoration() {
    const QUEUE: &str = "/v1/worker-access/queue";
    let h = Harness::new();
    let t = team(&h).await;
    let worker = t.james.post(WORKERS, registration()).await;
    let id = worker.str("id");
    let member = &t.olivia_membership;
    let access =
        |workspace: Value| json!({"projectId":"northwind","workerId":id,"workspaceId":workspace});
    let owner = access(worker.data()["workspaceId"].clone());
    grant(&t.james, &id, member, 1, true).await.data();
    let input = access(t.olivia.list(WORKERS).await[0]["workspaceId"].clone());
    let active = json!({"active":true,"epoch":0});
    let inactive = json!({"active":false});
    assert_eq!(
        h.anonymous().post(QUEUE, input.clone()).await.status,
        StatusCode::NOT_FOUND
    );
    let queue = h.queue();
    assert_eq!(queue.post(QUEUE, input.clone()).await.data(), &active);
    for field in ["projectId", "workerId", "workspaceId"] {
        let mut wrong = input.clone();
        wrong[field] = json!("elsewhere");
        assert_eq!(queue.post(QUEUE, wrong).await.data(), &inactive);
    }
    grant(&t.james, &id, member, 2, false).await.data();
    assert_eq!(queue.post(QUEUE, input.clone()).await.data(), &inactive);
    grant(&t.james, &id, member, 3, true).await.data();
    drop((t, queue));
    let h = h.reopen();
    assert_eq!(h.queue().post(QUEUE, owner).await.data(), &active);
    assert_eq!(
        h.queue().post(QUEUE, input).await.data(),
        &json!({"active":true,"epoch":2})
    );
}

#[tokio::test]
async fn one_account_cannot_exhaust_tickets_across_projects() {
    let h = Harness::new();
    let t = team(&h).await;
    for n in 0..2 {
        let body = json!({"requestId":format!("w{n}"),"name":"Worker","publicId":format!("w{n}")});
        let worker = t.james.post(WORKERS, body).await.str("id");
        for _ in 0..32 {
            issue(&t.james, &worker).await;
        }
    }
    t.james
        .post("/v1/projects", json!({"id":"other","name":"Other"}))
        .await
        .data();
    let workers = "/v1/projects/other/workers";
    let other = t.james.post(workers, registration()).await.str("id");
    t.james
        .post(&format!("{workers}/{other}/access"), json!({}))
        .await
        .fails(StatusCode::TOO_MANY_REQUESTS, "ticket_limit");
    let worker = t.james.post(WORKERS, registration()).await.str("id");
    grant(&t.james, &worker, &t.olivia_membership, 1, true)
        .await
        .data();
    issue(&t.olivia, &worker).await;
}
