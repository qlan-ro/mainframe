use axum::http::StatusCode;
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::json;

use super::{LIBRARY, publish};
use crate::support::{Harness, team};

#[tokio::test]
async fn invalid_snapshots_leave_no_artifact_or_request_record() {
    let harness = Harness::new();
    let t = team(&harness).await;
    for path in [
        "",
        "/tmp/file",
        "../file",
        "./a",
        "a//b",
        "a\\b",
        "c:x",
        "a\0b",
        "index.html",
        &"x".repeat(1025),
    ] {
        let mut input = publish("create");
        input["bundle"]["files"][1]["path"] = json!(path);
        t.james
            .post(LIBRARY, input)
            .await
            .fails(StatusCode::BAD_REQUEST, "invalid_bundle");
    }
    for (field, value) in [
        ("entrypoint", json!("missing")),
        ("files", json!([])),
        ("files", json!([{"path":"index.html","contentBase64":"?"}])),
    ] {
        let mut input = publish("create");
        input["bundle"][field] = value;
        t.james
            .post(LIBRARY, input)
            .await
            .fails(StatusCode::BAD_REQUEST, "invalid_bundle");
    }
    let mut extra = publish("create");
    extra["bundle"]["chatId"] = json!("private");
    t.james
        .post(LIBRARY, extra)
        .await
        .fails(StatusCode::UNPROCESSABLE_ENTITY, "invalid_body");
    assert!(t.james.list(LIBRARY).await.is_empty());
    t.james.post(LIBRARY, publish("create")).await.data();
    let mut changed = publish("create");
    changed["bundle"]["files"][1]["contentBase64"] = json!("YQ==");
    t.james
        .post(LIBRARY, changed)
        .await
        .fails(StatusCode::CONFLICT, "request_id_reused");
    assert_eq!(t.james.list(LIBRARY).await.len(), 1);
}

#[tokio::test]
async fn file_count_and_total_decoded_size_include_the_last_file() {
    let harness = Harness::new();
    let t = team(&harness).await;
    let mut input = publish("boundary");
    let files = input["bundle"]["files"].as_array_mut().unwrap();
    files.extend((2..129).map(|i| json!({"path":format!("{i}"), "contentBase64":""})));
    t.james
        .post(LIBRARY, input.clone())
        .await
        .fails(StatusCode::BAD_REQUEST, "invalid_bundle");
    input["bundle"]["files"].as_array_mut().unwrap().pop();
    input["bundle"]["files"][0]["contentBase64"] =
        json!(STANDARD.encode(vec![0; 10 * 1024 * 1024 - 2]));
    input["bundle"]["files"][127]["contentBase64"] = json!("YQ==");
    t.james
        .post(LIBRARY, input.clone())
        .await
        .fails(StatusCode::PAYLOAD_TOO_LARGE, "bundle_too_large");
    input["bundle"]["files"][127]["contentBase64"] = json!("");
    let id = t.james.post(LIBRARY, input.clone()).await.str("artifactId");
    let saved = t.olivia.get(&format!("{LIBRARY}/{id}")).await;
    assert!(saved.data()["bundle"] == input["bundle"]);
}
