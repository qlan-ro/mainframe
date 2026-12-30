use mainframe_types::chat::NO_PROJECT_ID;
use serde_json::json;

use super::*;
use crate::errors::ErrorCode;
use crate::input::golden::{fixture_keys, schema_properties};
use crate::test_support::{FakeDrafts, FakePort, FakePreviews, service_with_all};
use crate::test_tasks::FakeTasks;

fn caller(project: &str, working: bool) -> FakePort {
    let port = FakePort::new();
    let mut chat = port.add_chat("caller");
    chat.project_id = project.into();
    chat.working = working;
    port.put(chat);
    port
}

async fn call(port: FakePort, drafts: &FakeDrafts, args: Value) -> Result<Value, ToolError> {
    let (svc, ctx) = service_with_all(
        port,
        FakeTasks::default(),
        FakePreviews::default(),
        drafts.clone(),
        "caller",
    );
    run(&svc, &ctx, args).await
}

#[test]
fn schema_matches_the_input_struct() {
    let accept = json!({ "title": "Report", "entrypoint": "index.html", "paths": ["index.html"] });
    assert_eq!(
        schema_properties(&definition().input_schema),
        fixture_keys(&accept)
    );
    assert!(parse_args::<Input>(accept).is_ok());
}

#[test]
fn rejects_inputs_that_choose_scope_or_publish() {
    let cases = [
        (
            "project",
            json!({ "title": "R", "entrypoint": "a", "projectId": "other" }),
        ),
        (
            "chat",
            json!({ "title": "R", "entrypoint": "a", "chatId": "other" }),
        ),
        (
            "publish",
            json!({ "title": "R", "entrypoint": "a", "publish": true }),
        ),
        ("blank title", json!({ "title": "  ", "entrypoint": "a" })),
        (
            "long title",
            json!({ "title": "t".repeat(201), "entrypoint": "a" }),
        ),
        (
            "no paths",
            json!({ "title": "R", "entrypoint": "a", "paths": [] }),
        ),
        (
            "empty entrypoint",
            json!({ "title": "R", "entrypoint": "" }),
        ),
    ];
    for (name, args) in cases {
        assert!(parse_args::<Input>(args).is_err(), "{name}");
    }
}

#[tokio::test]
async fn captures_into_the_callers_own_project_and_chat() {
    let drafts = FakeDrafts::default();
    let args = json!({ "title": " Report ", "entrypoint": "out/index.html", "paths": ["out/index.html", "out/a.css"] });
    let result = call(caller("proj-a", true), &drafts, args).await.unwrap();

    assert_eq!(
        result,
        json!({ "artifactId": "draft-1", "title": "Report", "revision": 1 })
    );
    let requests = drafts.requests.lock().unwrap().clone();
    assert_eq!(
        requests,
        vec![DraftCaptureRequest {
            project_id: "proj-a".into(),
            chat_id: "caller".into(),
            title: " Report ".into(),
            entrypoint: "out/index.html".into(),
            paths: Some(vec!["out/index.html".into(), "out/a.css".into()]),
        }]
    );
}

#[tokio::test]
async fn refuses_without_a_project_or_an_active_turn() {
    let args = json!({ "title": "R", "entrypoint": "index.html" });
    let cases = [
        (
            "no project",
            caller(NO_PROJECT_ID, true),
            ErrorCode::ProjectNotFound,
        ),
        (
            "idle caller",
            caller("proj-a", false),
            ErrorCode::CallerNotActive,
        ),
    ];
    for (name, port, code) in cases {
        let drafts = FakeDrafts::default();
        let error = call(port, &drafts, args.clone()).await.unwrap_err();
        assert_eq!(error.code, code, "{name}");
        assert!(drafts.requests.lock().unwrap().is_empty(), "{name}");
    }
}

#[tokio::test]
async fn hands_a_rejected_capture_back_to_the_model() {
    let drafts = FakeDrafts {
        reject: Some("Path outside project".into()),
        ..FakeDrafts::default()
    };
    let args = json!({ "title": "R", "entrypoint": "../secret" });
    let error = call(caller("proj-a", true), &drafts, args)
        .await
        .unwrap_err();
    assert_eq!(error.code, ErrorCode::InvalidRequest);
    assert_eq!(error.message, "Path outside project");
}
