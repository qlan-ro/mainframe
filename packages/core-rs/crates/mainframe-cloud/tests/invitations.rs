use axum::http::StatusCode;
use serde_json::json;

use crate::support::{Harness, ISSUES, NORTHWIND, person};

const GONE: StatusCode = StatusCode::GONE;
const NOT_FOUND: StatusCode = StatusCode::NOT_FOUND;

#[tokio::test]
async fn an_invitation_grants_nothing_before_acceptance() {
    let harness = Harness::new();
    let james = harness.client(&person("James"));
    let olivia = harness.client(&person("Olivia"));
    james.create_northwind().await.data();
    james.invite("olivia@example.test").await;

    assert!(olivia.list("/v1/projects").await.is_empty());
    olivia
        .get(NORTHWIND)
        .await
        .fails(NOT_FOUND, "project_not_found");
    olivia
        .get(ISSUES)
        .await
        .fails(NOT_FOUND, "project_not_found");
    let pending = olivia.list("/v1/invitations").await;
    assert_eq!(pending[0]["projectName"], "Northwind");
    assert_eq!(pending[0]["email"], "olivia@example.test");
}

#[tokio::test]
async fn only_the_verified_invitee_can_accept_and_repeats_are_safe() {
    let harness = Harness::new();
    let james = harness.client(&person("James"));
    let olivia = harness.client(&person("Olivia"));
    let mallory = harness.client(&person("Mallory"));
    james.create_northwind().await.data();
    let invitation = james.invite("olivia@example.test").await;

    assert!(mallory.list("/v1/invitations").await.is_empty());
    mallory
        .accept(&invitation)
        .await
        .fails(NOT_FOUND, "invitation_not_found");
    let first = olivia.accept(&invitation).await;
    assert_eq!(first.str("role"), "member");
    assert_eq!(olivia.accept(&invitation).await.data(), first.data());
    assert!(olivia.list("/v1/invitations").await.is_empty());

    let members = james.list(&format!("{NORTHWIND}/members")).await;
    let roles: Vec<_> = members.iter().map(|m| (&m["name"], &m["role"])).collect();
    assert_eq!(
        roles,
        [
            (&json!("James"), &json!("owner")),
            (&json!("Olivia"), &json!("member"))
        ]
    );
    let path = format!("{NORTHWIND}/members");
    mallory
        .get(&path)
        .await
        .fails(NOT_FOUND, "project_not_found");
}

#[tokio::test]
async fn retries_return_the_same_project_and_invitation() {
    let harness = Harness::new();
    let james = harness.client(&person("James"));
    let olivia = harness.client(&person("Olivia"));
    let first = james.create_northwind().await;
    assert_eq!(james.create_northwind().await.data(), first.data());
    olivia
        .create_northwind()
        .await
        .fails(StatusCode::CONFLICT, "project_exists");

    let a = james.invite("olivia@example.test").await;
    assert_eq!(james.invite("OLIVIA@example.test").await, a);
    assert_eq!(
        james.list(&format!("{NORTHWIND}/invitations")).await.len(),
        1
    );
    let own = json!({"email": "james@example.test"});
    let reply = james.post(&format!("{NORTHWIND}/invitations"), own).await;
    reply.fails(StatusCode::CONFLICT, "already_member");
}

#[tokio::test]
async fn a_revoked_invitation_cannot_be_accepted() {
    let harness = Harness::new();
    let james = harness.client(&person("James"));
    let olivia = harness.client(&person("Olivia"));
    james.create_northwind().await.data();
    let invitation = james.invite("olivia@example.test").await;
    olivia
        .delete(&format!("{NORTHWIND}/invitations/{invitation}"))
        .await
        .fails(NOT_FOUND, "project_not_found");
    james
        .delete(&format!("{NORTHWIND}/invitations/{invitation}"))
        .await
        .data();
    assert!(olivia.list("/v1/invitations").await.is_empty());
    olivia
        .accept(&invitation)
        .await
        .fails(GONE, "invitation_revoked");
    olivia
        .get(NORTHWIND)
        .await
        .fails(NOT_FOUND, "project_not_found");
}

#[tokio::test]
async fn declined_and_expired_invitations_cannot_be_accepted() {
    let harness = Harness::new();
    let james = harness.client(&person("James"));
    let olivia = harness.client(&person("Olivia"));
    james.create_northwind().await.data();
    let declined = james.invite("olivia@example.test").await;
    olivia.decline(&declined).await.data();
    olivia.decline(&declined).await.data();
    olivia
        .accept(&declined)
        .await
        .fails(GONE, "invitation_declined");

    let expired = james.invite("olivia@example.test").await;
    assert_ne!(expired, declined);
    let sql = "UPDATE invitations SET expires_at = '2026-01-01T00:00:00.000Z' WHERE id = ?1";
    harness.sql(sql, &[&expired]);
    assert!(olivia.list("/v1/invitations").await.is_empty());
    assert!(
        james
            .list(&format!("{NORTHWIND}/invitations"))
            .await
            .is_empty()
    );
    olivia
        .accept(&expired)
        .await
        .fails(GONE, "invitation_expired");
    olivia
        .get(NORTHWIND)
        .await
        .fails(NOT_FOUND, "project_not_found");
}
