use axum::http::{Method, StatusCode};
use serde_json::{Value, json};

use super::{WORKERS, grant, registration};
use crate::support::{Client, Harness, Reply, team};

const QUEUE: &str = "/v1/workspace-queue";
const ENROLL: &str = "/v1/workspace-queue/credential";

async fn ticket(member: &Client, worker: &str) -> Value {
    let reply = member
        .post(&format!("{WORKERS}/{worker}/access"), json!({}))
        .await;
    json!({"projectId":"northwind", "workerId":worker,
           "workspaceId":reply.str("workspaceId"), "ticket":reply.str("ticket")})
}

fn workspace(ticket: &Value) -> Value {
    let mut ids = ticket.clone();
    ids.as_object_mut().unwrap().remove("ticket");
    ids
}

async fn ask(worker: &Client, credential: &str, ids: &Value) -> Reply {
    let bearer = format!("Bearer {credential}");
    let headers = [("authorization", bearer.as_str())];
    worker
        .send(Method::POST, QUEUE, Some(ids.clone()), &headers)
        .await
}

#[tokio::test]
async fn a_workspace_credential_outlives_its_ticket_and_follows_the_grant() {
    let h = Harness::new();
    let t = team(&h).await;
    let worker = h.anonymous();
    let id = t.james.post(WORKERS, registration()).await.str("id");
    let member = &t.olivia_membership;
    grant(&t.james, &id, member, 1, true).await.data();
    let olivia = ticket(&t.olivia, &id).await;
    let ids = workspace(&olivia);
    let credential = worker.post(ENROLL, olivia.clone()).await.str("credential");
    let release = json!({"ticket": olivia["ticket"]});
    let path = format!("{WORKERS}/{id}/access/release");
    t.olivia.post(&path, release).await.data();

    let active = json!({"active":true,"epoch":0});
    assert_eq!(ask(&worker, &credential, &ids).await.data(), &active);
    grant(&t.james, &id, member, 2, false).await.data();
    let ended = json!({"active":false});
    assert_eq!(ask(&worker, &credential, &ids).await.data(), &ended);
    grant(&t.james, &id, member, 3, true).await.data();
    drop((t, worker));
    let h = h.reopen();
    let restored = json!({"active":true,"epoch":2});
    let reply = ask(&h.anonymous(), &credential, &ids).await;
    assert_eq!(reply.data(), &restored);
}

#[tokio::test]
async fn only_the_workspaces_newest_credential_can_ask() {
    let h = Harness::new();
    let t = team(&h).await;
    let worker = h.anonymous();
    let id = t.james.post(WORKERS, registration()).await.str("id");
    grant(&t.james, &id, &t.olivia_membership, 1, true)
        .await
        .data();
    let james = ticket(&t.james, &id).await;
    let olivia = ticket(&t.olivia, &id).await;
    let old = worker.post(ENROLL, james.clone()).await.str("credential");
    let new = worker.post(ENROLL, james.clone()).await.str("credential");
    let ids = workspace(&james);
    ask(&worker, &new, &ids).await.data();
    for (credential, ids) in [
        (old.as_str(), &ids),
        ("", &ids),
        (james["ticket"].as_str().unwrap(), &ids),
        (new.as_str(), &workspace(&olivia)),
    ] {
        ask(&worker, credential, ids)
            .await
            .fails(StatusCode::UNAUTHORIZED, "unauthenticated");
    }
    worker
        .post(QUEUE, ids.clone())
        .await
        .fails(StatusCode::UNAUTHORIZED, "unauthenticated");
    let mut stolen = james.clone();
    stolen["workspaceId"] = olivia["workspaceId"].clone();
    worker
        .post(ENROLL, stolen)
        .await
        .fails(StatusCode::UNAUTHORIZED, "unauthenticated");
}
