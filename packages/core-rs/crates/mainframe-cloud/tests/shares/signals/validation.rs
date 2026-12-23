use axum::http::StatusCode;
use serde_json::json;

use super::{answered, offer, sdp, share};
use crate::support::{Harness, team};

#[tokio::test]
async fn descriptions_accept_only_gathered_data_channels_with_host_candidates() {
    let h = Harness::new();
    let t = team(&h).await;
    let base = share(&t).await;
    let valid = sdp("actpass");
    let body = json!({"sdp":valid, "transcript":"private"});
    let invalid = t.olivia.post(&base, body).await;
    invalid.fails(StatusCode::UNPROCESSABLE_ENTITY, "invalid_body");
    assert!(!invalid.body.to_string().contains("transcript"));
    for (name, invalid) in invalid_offers(&valid) {
        let reply = t.olivia.post(&base, json!({"sdp":invalid})).await;
        assert_eq!(reply.status, StatusCode::BAD_REQUEST, "{name}");
        assert_eq!(reply.body["code"], "invalid_sdp", "{name}");
        assert!(!reply.body.to_string().contains("private"));
    }
    assert!(t.james.list(&base).await.is_empty());
    let link = format!("{base}/{}", offer(&t, &base).await);
    t.james
        .put(&link, json!({"sdp":valid}))
        .await
        .fails(StatusCode::BAD_REQUEST, "invalid_sdp");
    let answer = sdp("passive").replace("192.0.2.1 45678 typ", "abc-123.local 45678 typ");
    t.james.put(&link, json!({"sdp":answer})).await.data();
    assert_eq!(t.olivia.get(&link).await.str("answer"), answer);
}

fn invalid_offers(valid: &str) -> Vec<(&'static str, String)> {
    let candidate = "a=candidate:101 1 udp 2122260223 192.0.2.2 45679 typ host\r\n";
    vec![
        ("message", "private".to_owned()),
        (
            "missing candidate",
            valid
                .lines()
                .filter(|l| !l.starts_with("a=candidate:"))
                .collect::<Vec<_>>()
                .join("\r\n"),
        ),
        ("relay", valid.replace("typ host", "typ relay")),
        ("stun", valid.replace("typ host", "typ srflx")),
        ("audio", format!("{valid}m=audio 9 UDP/TLS/RTP/SAVPF 0\r\n")),
        ("video", valid.replace("m=application", "m=video")),
        ("extra field", format!("{valid}a=message:private\r\n")),
        ("extra content", valid.replace("s=-", "s=private")),
        ("wrong role", sdp("active")),
        ("oversized", format!("{valid}{}", candidate.repeat(300))),
    ]
}

#[tokio::test(start_paused = true)]
async fn pending_and_answered_links_share_a_limit_until_expiry() {
    let h = Harness::new();
    let t = team(&h).await;
    let base = share(&t).await;
    answered(&t, &base).await;
    for _ in 1..4 {
        offer(&t, &base).await;
    }
    t.olivia
        .post(&base, json!({"sdp":sdp("actpass")}))
        .await
        .fails(StatusCode::TOO_MANY_REQUESTS, "connection_limit");
    tokio::time::advance(std::time::Duration::from_secs(20)).await;
    offer(&t, &base).await;
    assert_eq!(t.james.list(&base).await.len(), 1);
}

#[tokio::test(start_paused = true)]
async fn full_shares_and_projects_leave_capacity_for_other_projects() {
    use crate::support::{person, team_on};
    let h = Harness::new();
    let app = h.anonymous();
    let t = team_on(&app).await;
    let mut viewers = Vec::new();
    for i in 0..16 {
        let viewer = app.with_member(&person(&format!("viewer{i}")));
        viewer.accept(&t.james.invite().await).await.data();
        viewers.push(viewer);
    }
    for i in 0..5 {
        let body = json!({"requestId":format!("share{i}"),"sourceId":format!("branch_{i:021}"),"audience":"project"});
        let id = t.james.post(super::SHARES, body).await.str("id");
        let path = format!("{}/{id}/signals", super::SHARES);
        if i < 4 {
            for viewer in &viewers {
                for _ in 0..4 {
                    viewer
                        .post(&path, json!({"sdp":sdp("actpass")}))
                        .await
                        .data();
                }
            }
        }
        t.olivia
            .post(&path, json!({"sdp":sdp("actpass")}))
            .await
            .fails(StatusCode::TOO_MANY_REQUESTS, "connection_limit");
    }
    t.olivia
        .post("/v1/projects", json!({"id":"other","name":"Other"}))
        .await
        .data();
    let base = "/v1/projects/other/shares";
    let id = t.olivia.post(base, super::grant()).await.str("id");
    t.olivia
        .post(&format!("{base}/{id}/source"), json!({}))
        .await
        .data();
    t.olivia
        .post(
            &format!("{base}/{id}/signals"),
            json!({"sdp":sdp("actpass")}),
        )
        .await
        .data();
}
