mod source;
mod validation;

use axum::http::StatusCode;
use serde_json::json;

use super::{SHARES, grant};
use crate::support::{Harness, NORTHWIND, Team, person, team, team_on};

fn sdp(setup: &str) -> String {
    let fingerprint = ["AB"; 32].join(":");
    [
        "v=0", "o=- 12345 2 IN IP4 127.0.0.1", "s=-", "t=0 0",
        "a=group:BUNDLE 0", "a=extmap-allow-mixed", "a=msid-semantic: WMS",
        "m=application 45678 UDP/DTLS/SCTP webrtc-datachannel", "c=IN IP4 192.0.2.1",
        "a=candidate:100 1 udp 2122260223 192.0.2.1 45678 typ host generation 0 ufrag abcd network-cost 999",
        "a=ice-ufrag:abcd", "a=ice-pwd:abcdefghijklmnopqrstuvwxyz", "a=ice-options:trickle",
        &format!("a=fingerprint:sha-256 {fingerprint}"), &format!("a=setup:{setup}"),
        "a=mid:0", "a=sctp-port:5000", "a=max-message-size:262144", "",
    ].join("\r\n")
}

async fn share(t: &Team) -> String {
    let id = t.james.post(SHARES, grant()).await.str("id");
    format!("{SHARES}/{id}/signals")
}

async fn offer(t: &Team, base: &str) -> String {
    t.olivia
        .post(base, json!({"sdp":sdp("actpass")}))
        .await
        .str("connectionId")
}

#[tokio::test]
async fn the_author_answers_once_and_the_viewer_can_end_the_link() {
    let h = Harness::new();
    let t = team(&h).await;
    let base = share(&t).await;
    let id = offer(&t, &base).await;
    let link = format!("{base}/{id}");
    let viewer = &t.olivia_membership;
    assert_eq!(
        t.james.list(&base).await,
        [json!({
            "connectionId":id, "viewerMembershipId":viewer, "sdp":sdp("actpass")
        })]
    );
    assert_eq!(
        t.olivia.get(&link).await.data(),
        &json!({
            "viewerMembershipId":viewer, "answer":null
        })
    );
    let body = json!({"sdp":sdp("active")});
    assert_eq!(t.james.put(&link, body.clone()).await.data(), &json!(null));
    t.james
        .put(&link, body)
        .await
        .fails(StatusCode::CONFLICT, "already_answered");
    assert!(t.james.list(&base).await.is_empty());
    for peer in [&t.olivia, &t.james] {
        assert_eq!(
            peer.get(&link).await.data(),
            &json!({
                "viewerMembershipId":viewer, "answer":sdp("active")
            })
        );
    }
    t.olivia.delete(&link).await.data();
    t.james
        .get(&link)
        .await
        .fails(StatusCode::NOT_FOUND, "connection_not_found");
}

async fn answered(t: &Team, base: &str) -> String {
    let link = format!("{base}/{}", offer(t, base).await);
    t.james
        .put(&link, json!({"sdp":sdp("active")}))
        .await
        .data();
    link
}

#[tokio::test]
async fn even_another_authorized_viewer_cannot_use_the_connection() {
    let h = Harness::new();
    let app = h.anonymous();
    let t = team_on(&app).await;
    let sam = app.with_member(&person("Sam"));
    sam.accept(&t.james.invite("sam@example.test").await)
        .await
        .data();
    let base = share(&t).await;
    let input = json!({"sdp":sdp("actpass")});
    app.post(&base, input.clone())
        .await
        .fails(StatusCode::UNAUTHORIZED, "unauthenticated");
    t.james
        .post(&base, input)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    let link = format!("{base}/{}", offer(&t, &base).await);
    t.olivia
        .get(&base)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    t.olivia
        .put(&link, json!({"sdp":sdp("active")}))
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    t.james
        .put(&link, json!({"sdp":sdp("active")}))
        .await
        .data();
    sam.get(&link)
        .await
        .fails(StatusCode::NOT_FOUND, "connection_not_found");
    sam.delete(&link)
        .await
        .fails(StatusCode::NOT_FOUND, "connection_not_found");
    t.james.delete(&link).await.data();
    t.olivia
        .get(&link)
        .await
        .fails(StatusCode::NOT_FOUND, "connection_not_found");
}

#[tokio::test]
async fn leaving_and_rejoining_the_whole_project_requires_a_new_offer() {
    let h = Harness::new();
    let t = team(&h).await;
    let base = share(&t).await;
    let link = answered(&t, &base).await;
    let pending = format!("{base}/{}", offer(&t, &base).await);
    t.james
        .delete(&format!("{NORTHWIND}/members/{}", t.olivia_membership))
        .await
        .data();
    assert!(t.james.list(&base).await.is_empty());
    t.olivia
        .accept(&t.james.invite("olivia@example.test").await)
        .await
        .data();
    t.james
        .put(&pending, json!({"sdp":sdp("active")}))
        .await
        .fails(StatusCode::NOT_FOUND, "connection_not_found");
    for peer in [&t.james, &t.olivia] {
        peer.get(&link)
            .await
            .fails(StatusCode::NOT_FOUND, "connection_not_found");
    }
    answered(&t, &base).await;
}

#[tokio::test]
async fn a_link_cannot_follow_a_different_share_revision_or_router() {
    let h = Harness::new();
    let t = team(&h).await;
    let base = share(&t).await;
    let share = base.strip_suffix("/signals").unwrap();
    let id = offer(&t, &base).await;
    let link = format!("{base}/{id}");
    let other = t
        .james
        .post(
            SHARES,
            json!({
                "requestId":"other", "sourceId":"branch_NbEkD1IRGwPs_7t8haZm3", "audience":"project"
            }),
        )
        .await
        .str("id");
    let wrong = format!("{SHARES}/{other}/signals/{id}");
    t.olivia
        .get(&wrong)
        .await
        .fails(StatusCode::NOT_FOUND, "connection_not_found");
    h.client(&person("Olivia"))
        .get(&link)
        .await
        .fails(StatusCode::NOT_FOUND, "connection_not_found");
    assert_eq!(t.james.list(&base).await.len(), 1);
    t.james
        .patch(
            share,
            json!({"revision":1, "audience":"selected", "membershipIds":[t.olivia_membership]}),
        )
        .await
        .data();
    assert!(t.james.list(&base).await.is_empty());
    t.olivia
        .get(&link)
        .await
        .fails(StatusCode::NOT_FOUND, "connection_not_found");
}

#[tokio::test]
async fn revoking_a_share_ends_its_active_connections_for_both_peers() {
    let h = Harness::new();
    let t = team(&h).await;
    let base = share(&t).await;
    let new = answered(&t, &base).await;
    t.james
        .delete(base.strip_suffix("/signals").unwrap())
        .await
        .data();
    for peer in [&t.james, &t.olivia] {
        peer.get(&new)
            .await
            .fails(StatusCode::NOT_FOUND, "share_not_found");
    }
}

#[tokio::test(start_paused = true)]
async fn unanswered_offers_expire_and_both_peers_must_renew_their_own_access() {
    use tokio::time::{Duration, advance};

    let h = Harness::new();
    let t = team(&h).await;
    let base = share(&t).await;
    let pending = format!("{base}/{}", offer(&t, &base).await);
    let no_viewer = answered(&t, &base).await;
    let no_owner = answered(&t, &base).await;
    let active = answered(&t, &base).await;
    advance(Duration::from_secs(12)).await;
    for peer in [&t.olivia, &t.james] {
        peer.get(&pending).await.data();
        peer.get(&active).await.data();
    }
    t.james.get(&no_viewer).await.data();
    t.olivia.get(&no_owner).await.data();
    advance(Duration::from_secs(8)).await;
    for link in [&pending, &no_viewer, &no_owner] {
        t.james
            .get(link)
            .await
            .fails(StatusCode::NOT_FOUND, "connection_not_found");
    }
    assert!(t.james.list(&base).await.is_empty());
    t.olivia.get(&active).await.data();
}

#[tokio::test]
async fn restoring_a_worker_grant_does_not_restore_pending_or_answered_connections() {
    use crate::workers::{WORKERS, grant as set_grant, registration};

    let h = Harness::new();
    let t = team(&h).await;
    let worker = t.james.post(WORKERS, registration()).await.str("id");
    let mut branch = grant();
    branch["workerId"] = json!(worker);
    let id = t.james.post(SHARES, branch).await.str("id");
    let base = format!("{SHARES}/{id}/signals");
    let member = &t.olivia_membership;
    let input = json!({"sdp":sdp("actpass")});
    t.olivia
        .post(&base, input)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
    set_grant(&t.james, &worker, member, 1, true).await.data();
    let link = answered(&t, &base).await;
    let pending = format!("{base}/{}", offer(&t, &base).await);
    set_grant(&t.james, &worker, member, 2, false).await.data();
    set_grant(&t.james, &worker, member, 3, true).await.data();
    assert!(t.james.list(&base).await.is_empty());
    t.james
        .put(&pending, json!({"sdp":sdp("active")}))
        .await
        .fails(StatusCode::NOT_FOUND, "connection_not_found");
    t.james
        .get(&link)
        .await
        .fails(StatusCode::NOT_FOUND, "connection_not_found");
    t.olivia
        .get(&link)
        .await
        .fails(StatusCode::NOT_FOUND, "share_not_found");
}
