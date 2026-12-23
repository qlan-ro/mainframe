use serde_json::json;

use super::*;
use crate::errors::ErrorCode;
use crate::input::golden::{fixture_keys, schema_properties};
use crate::test_support::{FakeDrafts, FakePort, FakePreviews, service_with_all};
use crate::test_tasks::FakeTasks;

async fn call(working: bool, drafts: &FakeDrafts, args: Value) -> Result<Value, ToolError> {
    let port = FakePort::new();
    let mut chat = port.add_chat("caller");
    chat.project_id = "proj-a".into();
    chat.working = working;
    port.put(chat);
    let (svc, ctx) = service_with_all(
        port,
        FakeTasks::default(),
        FakePreviews::default(),
        drafts.clone(),
        "caller",
    );
    run(&svc, &ctx, args).await
}

fn accept() -> Value {
    json!({
        "artifactId": "d", "revision": 3,
        "files": [{ "path": "index.html", "text": "<p>new</p>" }],
        "paths": ["a.css"], "remove": ["b.css"]
    })
}

#[test]
fn schema_matches_the_input_struct() {
    assert_eq!(
        schema_properties(&definition().input_schema),
        fixture_keys(&accept())
    );
    assert!(parse_args::<Input>(accept()).is_ok());
}

#[test]
fn rejects_a_missing_revision_an_empty_change_and_any_scope() {
    for (field, value) in [
        ("revision", Value::Null),
        ("revision", json!(0)),
        ("artifactId", json!("../d")),
        ("projectId", json!("other")),
        ("publish", json!(true)),
        ("paths", json!(vec!["a"; 128])),
    ] {
        let mut args = accept();
        args[field] = value;
        assert!(parse_args::<Input>(args).is_err(), "{field}");
    }
    assert!(parse_args::<Input>(json!({ "artifactId": "d", "revision": 1 })).is_err());
}

#[tokio::test]
async fn writes_as_the_calling_chat_in_its_own_project_during_a_turn() {
    let drafts = FakeDrafts::default();
    let idle = call(false, &drafts, accept()).await.unwrap_err();
    assert_eq!(idle.code, ErrorCode::CallerNotActive);
    assert!(drafts.revisions.lock().unwrap().is_empty());

    let result = call(true, &drafts, accept()).await.unwrap();
    assert_eq!(
        result,
        json!({ "artifactId": "d", "title": "Report", "revision": 4 })
    );
    assert_eq!(
        drafts.revisions.lock().unwrap().clone(),
        vec![DraftRevisionRequest {
            project_id: "proj-a".into(),
            chat_id: "caller".into(),
            draft_id: "d".into(),
            expected_revision: 3,
            paths: vec!["a.css".into()],
            texts: vec![("index.html".into(), "<p>new</p>".into())],
            remove: vec!["b.css".into()],
        }]
    );
}
