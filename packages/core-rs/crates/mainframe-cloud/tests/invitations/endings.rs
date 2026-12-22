use axum::http::StatusCode;
use serde_json::json;

use crate::support::{Client, Harness, NORTHWIND, person, team};

const GONE: StatusCode = StatusCode::GONE;

async fn end(caller: &Client, membership: &str) {
    let path = format!("{NORTHWIND}/members/{membership}");
    caller.delete(&path).await.data();
}

#[tokio::test]
async fn removal_revokes_every_pending_link_but_not_one_created_afterwards() {
    let h = Harness::new();
    let t = team(&h).await;
    let unused = t.james.invite().await;
    end(&t.james, &t.olivia_membership).await;
    for holder in [&t.olivia, &h.client(&person("Erin"))] {
        let reply = holder.accept(&unused).await;
        reply.fails(GONE, "invitation_revoked");
    }
    let fresh = t.james.invite().await;
    end(&t.james, &t.olivia_membership).await;
    assert_eq!(t.olivia.accept(&fresh).await.str("role"), "member");
}

#[tokio::test]
async fn a_leaver_cannot_return_through_an_older_link_that_still_works_for_others() {
    let h = Harness::new();
    let t = team(&h).await;
    let unused = t.james.invite().await;
    h.sql(
        "UPDATE invitations SET created_at='2000-01-01' WHERE status='pending'",
        &[],
    );
    end(&t.olivia, &t.olivia_membership).await;
    t.olivia
        .accept(&unused)
        .await
        .fails(GONE, "membership_ended");
    let erin = h.client(&person("Erin"));
    assert_eq!(erin.accept(&unused).await.str("role"), "member");
    let fresh = t.james.invite().await;
    assert_eq!(t.olivia.accept(&fresh).await.str("role"), "member");
}

#[tokio::test]
async fn a_former_owners_links_end_when_they_are_removed_or_leave() {
    for removed in [true, false] {
        let h = Harness::new();
        let t = team(&h).await;
        let former = t.james.invite().await;
        let transfer = json!({"membershipId": t.olivia_membership});
        let path = format!("{NORTHWIND}/transfer");
        t.james.post(&path, transfer).await.data();
        let current = t.olivia.invite().await;
        let caller = if removed { &t.olivia } else { &t.james };
        end(caller, &t.james_membership).await;
        let erin = h.client(&person("Erin"));
        erin.accept(&former).await.fails(GONE, "invitation_revoked");
        let reply = erin.accept(&current).await;
        if removed {
            reply.fails(GONE, "invitation_revoked");
        } else {
            assert_eq!(reply.str("role"), "member");
        }
    }
}
