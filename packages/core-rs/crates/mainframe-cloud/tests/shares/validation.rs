use axum::http::StatusCode;
use serde_json::json;

use super::{SHARES, grant, selected};
use crate::support::{Harness, team};

#[tokio::test]
async fn reject_private_identifiers_unexpected_content_and_invalid_selections() {
    let h = Harness::new();
    let t = team(&h).await;
    for source in [
        "plan.md",
        "/home/user/session",
        "https://example.test/a",
        "8kf5Mavp9LWgkT-Hw4J_e",
        "branch_short",
        "branch_8kf5Mavp9LWgkT-Hw4J_e/other",
    ] {
        let mut input = grant();
        input["sourceId"] = json!(source);
        t.james
            .post(SHARES, input)
            .await
            .fails(StatusCode::BAD_REQUEST, "invalid_source");
    }
    for field in ["title", "transcript", "workspaceId", "ownerId"] {
        let mut input = grant();
        input[field] = json!("unexpected");
        t.james
            .post(SHARES, input)
            .await
            .fails(StatusCode::UNPROCESSABLE_ENTITY, "invalid_body");
    }
    let mut extra = grant();
    extra["membershipIds"] = json!([t.olivia_membership]);
    let mut unknown = grant();
    unknown["audience"] = json!("anyone");
    for input in [extra, selected(&[]), unknown] {
        t.james
            .post(SHARES, input)
            .await
            .fails(StatusCode::BAD_REQUEST, "invalid_audience");
    }
    for input in [
        selected(&[&t.james_membership]),
        selected(&[&t.olivia_membership, &t.olivia_membership]),
    ] {
        t.james
            .post(SHARES, input)
            .await
            .fails(StatusCode::BAD_REQUEST, "invalid_recipient");
    }
    assert!(t.james.list(SHARES).await.is_empty());
}

#[tokio::test]
async fn malformed_or_unknown_worker_ids_never_fall_back_to_personal_sharing() {
    let h = Harness::new();
    let t = team(&h).await;
    let mut input = grant();
    input["workerId"] = json!(null);
    t.james
        .post(SHARES, input.clone())
        .await
        .fails(StatusCode::UNPROCESSABLE_ENTITY, "invalid_body");
    input["workerId"] = json!("unexpected");
    t.james
        .post(SHARES, input)
        .await
        .fails(StatusCode::NOT_FOUND, "worker_not_found");
    assert!(t.olivia.list(SHARES).await.is_empty());
}
