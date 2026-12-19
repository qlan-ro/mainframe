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
    for field in ["title", "transcript", "workerId", "ownerId"] {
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
