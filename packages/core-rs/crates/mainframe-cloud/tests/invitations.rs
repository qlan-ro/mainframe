mod endings;

use crate::support::{Client, Harness, ISSUES, NORTHWIND, device, person};
use axum::http::StatusCode;
use serde_json::json;

const GONE: StatusCode = StatusCode::GONE;
const NOT_FOUND: StatusCode = StatusCode::NOT_FOUND;
const INVITES: &str = "/v1/projects/northwind/invitations";
const PREVIEW: &str = "/v1/invitations/preview";

#[tokio::test]
async fn preview_names_the_inviter_without_granting_access_or_exposing_the_link() {
    let h = Harness::new();
    let owner = h.client(&person("Owner"));
    let guest = h.client(&person("Guest"));
    let project = owner.create_northwind().await;
    assert_eq!(owner.create_northwind().await.data(), project.data());
    guest
        .create_northwind()
        .await
        .fails(StatusCode::CONFLICT, "project_exists");
    let created = owner.post(INVITES, device()).await;
    let link = created.str("link");
    assert!(link.starts_with("mainframe://invite#"));
    let preview = guest.post(PREVIEW, json!({"link":link})).await;
    assert_eq!(preview.str("inviterName"), "Owner");
    assert_eq!(preview.str("projectName"), "Northwind");
    assert!(preview.data().get("link").is_none());
    let mut listed = preview.data().clone();
    let invitee = listed.as_object_mut().unwrap().remove("invitee").unwrap();
    assert_eq!(owner.list(INVITES).await, [listed]);
    assert!(guest.list("/v1/projects").await.is_empty());
    for path in [NORTHWIND, ISSUES, INVITES] {
        guest.get(path).await.fails(NOT_FOUND, "project_not_found");
    }
    guest
        .accept(&created.str("id"))
        .await
        .fails(NOT_FOUND, "invitation_not_found");
    owner
        .accept(&link)
        .await
        .fails(StatusCode::CONFLICT, "already_member");
    let joined = guest.accept(&link).await;
    assert_eq!(joined.str("role"), "member");
    assert_eq!(
        invitee,
        json!({"userId":guest.get("/v1/me").await.str("id"),"membershipId":joined.str("membershipId")}),
        "the device proves the membership before it exists"
    );
    assert_eq!(joined.data(), guest.accept(&link).await.data());
    guest
        .post(INVITES, device())
        .await
        .fails(StatusCode::FORBIDDEN, "owner_required");
    assert!(owner.list(INVITES).await.is_empty());
}

#[tokio::test]
async fn the_person_who_joined_can_preview_again_until_their_access_ends() {
    let h = Harness::new();
    let owner = h.client(&person("Owner"));
    let guest = h.client(&person("Guest"));
    let other = h.client(&person("Other"));
    owner.create_northwind().await.data();
    let link = owner.invite().await;
    let preview = |client: &Client| {
        let client = client.clone();
        let body = json!({"link": link});
        async move { client.post(PREVIEW, body).await }
    };
    let before = preview(&guest).await;
    let joined = guest.accept(&link).await;
    let after = preview(&guest).await;
    assert_eq!(after.data(), before.data());
    assert_eq!(
        after.data()["invitee"]["membershipId"],
        joined.data()["membershipId"]
    );
    for client in [&owner, &other] {
        preview(client).await.fails(GONE, "invitation_used");
    }
    let membership = joined.str("membershipId");
    let path = format!("{NORTHWIND}/members/{membership}");
    owner.delete(&path).await.data();
    preview(&guest).await.fails(GONE, "invitation_used");
    let next = owner.invite().await;
    guest.accept(&next).await.data();
    preview(&guest).await.fails(GONE, "invitation_used");
}

#[tokio::test]
async fn the_first_account_to_accept_wins() {
    let h = Harness::new();
    let owner = h.client(&person("Owner"));
    owner.create_northwind().await.data();
    let a = h.client(&person("A"));
    let b = h.client(&person("B"));
    let link = owner.invite().await;
    let (a, b) = tokio::join!(a.accept(&link), b.accept(&link));
    let (winner, loser) = if a.status.is_success() {
        (a, b)
    } else {
        (b, a)
    };
    assert_eq!(winner.str("role"), "member");
    loser.fails(GONE, "invitation_used");
    assert_eq!(owner.list(&format!("{NORTHWIND}/members")).await.len(), 2);
}

#[tokio::test]
async fn withdrawn_declined_and_expired_links_have_no_access() {
    let h = Harness::new();
    let owner = h.client(&person("Owner"));
    let guest = h.client(&person("Guest"));
    owner.create_northwind().await.data();
    let invite = owner.post(INVITES, device()).await;
    let revoke = format!("{INVITES}/{}", invite.str("id"));
    guest
        .delete(&revoke)
        .await
        .fails(NOT_FOUND, "project_not_found");
    owner.delete(&revoke).await.data();
    guest
        .accept(&invite.str("link"))
        .await
        .fails(GONE, "invitation_revoked");
    let declined = owner.invite().await;
    guest.decline(&declined).await.data();
    guest.decline(&declined).await.data();
    guest
        .accept(&declined)
        .await
        .fails(GONE, "invitation_declined");
    let expired = owner.invite().await;
    h.sql(
        "UPDATE invitations SET expires_at='2000-01-01' WHERE status='pending'",
        &[],
    );
    guest
        .accept(&expired)
        .await
        .fails(GONE, "invitation_expired");
    guest
        .post(PREVIEW, json!({"link":expired}))
        .await
        .fails(GONE, "invitation_expired");
    assert!(owner.list(INVITES).await.is_empty());
    guest
        .get(NORTHWIND)
        .await
        .fails(NOT_FOUND, "project_not_found");
}

#[tokio::test]
async fn failed_guesses_count_across_routes_and_only_for_the_caller() {
    let h = Harness::new();
    let owner = h.client(&person("Owner"));
    let guest = h.client(&person("Guest"));
    owner.create_northwind().await.data();
    let link = owner.invite().await;
    for _ in 0..20 {
        guest
            .post(PREVIEW, json!({"link":"wrong"}))
            .await
            .fails(NOT_FOUND, "invitation_not_found");
    }
    guest
        .accept(&link)
        .await
        .fails(StatusCode::TOO_MANY_REQUESTS, "invitation_limit");
    owner.post(PREVIEW, json!({"link":link})).await.data();
    h.sql("UPDATE invitation_attempts SET started=started-60", &[]);
    guest.accept(&link).await.data();
}
