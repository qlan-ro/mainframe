//! What a todo's later edits and its deletion leave behind.

use axum::http::StatusCode;
use serde_json::{Value, json};

use crate::test_support::Harness;

#[tokio::test]
async fn a_blank_milestone_clears_it_and_creates_none() {
    let h = Harness::new().await;
    let todo = h
        .create_todo(json!({ "title": "T", "milestone": "v2" }))
        .await;
    let request = format!("PATCH /todos/{}", todo["id"].as_str().unwrap());

    let (status, patched) = h.call(&request, json!({ "milestone": "" })).await;

    assert_eq!(status, StatusCode::OK, "{patched}");
    assert_eq!(patched["todo"]["milestone"], Value::Null);
    let blank = h
        .create_todo(json!({ "title": "U", "milestone": " " }))
        .await;
    assert_eq!(blank["milestone"], Value::Null);
}

#[tokio::test]
async fn deleting_a_todo_deletes_its_attachment_files() {
    let h = Harness::new().await;
    let todo = h.create_todo(json!({ "title": "T" })).await;
    let id = todo["id"].as_str().unwrap();
    let upload = json!({ "filename": "a.txt", "mimeType": "text/plain", "data": "aGk=" });
    let (status, body) = h
        .call(&format!("POST /todos/{id}/attachments"), upload)
        .await;
    assert_eq!(status, StatusCode::CREATED, "{body}");
    let files = h.dir.path().join("attachments").join(id);
    assert!(files.is_dir());

    let (status, _) = h.call(&format!("DELETE /todos/{id}"), Value::Null).await;

    assert_eq!(status, StatusCode::NO_CONTENT);
    assert!(!files.exists(), "{}", files.display());
}
