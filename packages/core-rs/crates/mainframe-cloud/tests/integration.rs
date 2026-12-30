#![allow(clippy::unwrap_used, reason = "test assertions")]

mod access;
mod artifacts;
mod backup;
mod bots;
mod handoff_endings;
mod handoffs;
mod invitations;
mod issues;
mod knowledge;
mod membership;
mod notices;
mod notices_of_your_own;
mod revisions;
mod service;
mod settings;
mod shares;
mod storage;
mod support;
mod templates;
mod workers;

#[tokio::test]
async fn workspace_excludes_ended_memberships_and_pre_join_assignments() {
    use serde_json::json;
    let harness = support::Harness::new();
    let t = support::team(&harness).await;
    let url = "/v1/workspace";
    let project = "/v1/projects/northwind";
    let issue = t.james.post(&format!("{project}/issues"), json!({
        "title":"Review architecture", "assigneeId": t.olivia_membership, "requestId":"review"
    })).await;
    let visible = t.olivia.get(url).await;
    assert_eq!(visible.data()["issues"], json!([issue.data()]));
    assert_eq!(
        visible.data()["projects"][0]["membershipId"],
        t.olivia_membership
    );
    t.james
        .delete(&format!("{project}/members/{}", t.olivia_membership))
        .await
        .data();
    let invitation = t.james.invite().await;
    let removed = t.olivia.get(url).await;
    assert_eq!(removed.data()["issues"], json!([]));
    assert_eq!(removed.data()["projects"], json!([]));
    assert!(removed.data().get("invitations").is_none());
    t.olivia.accept(&invitation).await.data();
    let rejoined = t.olivia.get(url).await;
    assert_ne!(
        rejoined.data()["projects"][0]["membershipId"],
        t.olivia_membership
    );
    assert_eq!(rejoined.data()["issues"][0]["assigneeId"], json!(null));
}
