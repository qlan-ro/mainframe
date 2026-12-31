use std::sync::{Arc, Mutex};

use mainframe_types::sync::LockExt as _;
use serde_json::json;

use super::*;
use crate::errors::{ErrorCode, PortError};
use crate::input::golden::{fixture_keys, schema_properties};
use crate::ports::{BotKind, BoxFuture, SessionFiles};
use crate::test_support::{FakeDrafts, FakePort, FakePreviews, call_ctx, chat_view, service_parts};
use crate::test_tasks::FakeTasks;
use crate::tools::Tool;

#[derive(Clone, Default)]
struct FakeFiles(Arc<Mutex<Vec<PictureRequest>>>);

impl SessionFiles for FakeFiles {
    fn folder(&self, _: String, chat_id: String) -> BoxFuture<'_, Result<String, PortError>> {
        Box::pin(async move {
            if chat_id == "deleted" {
                return Err(PortError::Public(ToolError::invalid("Gone.")));
            }
            Ok(format!("/work/{chat_id}"))
        })
    }

    fn keep_pictures(
        &self,
        request: PictureRequest,
    ) -> BoxFuture<'_, Result<Vec<String>, PortError>> {
        self.0.lock_recover().push(request);
        Box::pin(async { Ok(vec!["b1".into(), "a1".into()]) })
    }
}

/// An assistant mid-turn beside a session of another project it started, and one it did not.
fn assistant() -> (Arc<OrchestrationService>, CallCtx, FakeFiles) {
    let port = FakePort::new();
    let mut coordinator = port.add_chat("coordinator");
    coordinator.working = true;
    port.put(coordinator);
    port.put(ChatView {
        project_id: "other".into(),
        created_by_chat_id: Some("coordinator".into()),
        ..chat_view("started")
    });
    port.add_chat("deleted");
    port.put(ChatView {
        project_id: "other".into(),
        ..chat_view("stranger")
    });
    port.lock()
        .bots
        .insert("coordinator".into(), BotKind::Assistant);
    let files = FakeFiles::default();
    let parts = service_parts(
        port,
        FakeTasks::default(),
        FakePreviews::default(),
        FakeDrafts::default(),
    );
    let svc = Arc::new(parts.with_session_files(Arc::new(files.clone())));
    let ctx = call_ctx(&svc, "coordinator");
    (svc, ctx, files)
}

fn change(chat: &str) -> Value {
    json!({ "kind": "change", "chatId": chat, "before": "shots/before.png",
        "after": "shots/after.png", "prUrl": "https://github.com/acme/larder/pull/7" })
}

fn findings() -> Value {
    json!({ "kind": "findings", "chatId": "started",
        "findings": [{ "severity": "high", "text": "Retries never stop", "path": "a.ts", "line": 3 }] })
}

fn chart() -> Value {
    json!({ "kind": "chart", "chatId": "started", "title": "Test time", "style": "bars",
        "points": [{ "label": "Mon", "value": 1 }, { "label": "Tue", "value": 2.5, "text": "2.5s" }],
        "table": { "columns": ["Suite", "Change"], "rows": [["Import", "+1s"]] } })
}

#[test]
fn the_schema_and_the_struct_take_the_same_input() {
    let mut keys = std::collections::BTreeSet::new();
    for accepted in [change("started"), findings(), chart()] {
        keys.extend(fixture_keys(&accepted));
        parse_args::<Input>(accepted).unwrap();
    }
    assert_eq!(schema_properties(&definition().input_schema), keys);
}

#[test]
fn refuses_what_it_could_not_draw() {
    let with = |mut base: Value, key: &str, value: Value| {
        base[key] = value;
        base
    };
    let cases = [
        (
            "a picture is missing",
            json!({ "kind": "change", "before": "b.png" }),
        ),
        (
            "a web page for a PR",
            with(change("c"), "prUrl", json!("http://example.com/7")),
        ),
        (
            "an address without a host",
            with(change("c"), "prUrl", json!("https://")),
        ),
        (
            "an address that can't be parsed",
            with(change("c"), "prUrl", json!("https://acme:pull/7")),
        ),
        ("no findings", with(findings(), "findings", json!([]))),
        (
            "a line without a file",
            with(
                findings(),
                "findings",
                json!([{ "severity": "low", "text": "x", "line": 2 }]),
            ),
        ),
        (
            "an unknown severity",
            with(
                findings(),
                "findings",
                json!([{ "severity": "fatal", "text": "x" }]),
            ),
        ),
        (
            "one point",
            with(chart(), "points", json!([{ "label": "Mon", "value": 1 }])),
        ),
        (
            "bars below zero",
            with(
                chart(),
                "points",
                json!([{ "label": "a", "value": -1 }, { "label": "b", "value": 1 }]),
            ),
        ),
        (
            "an uneven table",
            with(
                chart(),
                "table",
                json!({ "columns": ["a", "b"], "rows": [["1"]] }),
            ),
        ),
        (
            "a field of another kind",
            with(chart(), "before", json!("b.png")),
        ),
        ("an unknown kind", json!({ "kind": "page" })),
    ];
    for (name, args) in cases {
        assert!(parse_args::<Input>(args).is_err(), "{name}");
    }
}

#[tokio::test]
async fn pictures_are_kept_with_the_assistant_and_read_from_the_session() {
    let (svc, ctx, files) = assistant();
    let shown = Tool::ResultShow
        .run(&svc, &ctx, change("started"))
        .await
        .unwrap();
    assert_eq!(
        shown,
        json!({ "shown": "change",
            "pictures": { "chatId": "coordinator", "before": "b1", "after": "a1" } })
    );
    let asked = files.0.lock_recover().remove(0);
    assert_eq!(
        (asked.chat_id.as_str(), asked.source_chat_id.as_str()),
        ("coordinator", "started")
    );
    assert_eq!(asked.source_project_id, "other");
    assert_eq!(asked.paths, ["shots/before.png", "shots/after.png"]);
}

#[tokio::test]
async fn a_session_the_assistant_cannot_reach_shows_nothing() {
    let (svc, ctx, files) = assistant();
    let refused = Tool::ResultShow.run(&svc, &ctx, change("stranger")).await;
    assert_eq!(refused.unwrap_err().code, ErrorCode::ChatNotFound);
    assert!(files.0.lock_recover().is_empty());
}

#[tokio::test]
async fn findings_name_the_folder_their_files_are_in_while_there_is_one() {
    let (svc, ctx, _) = assistant();
    for (chat, folder) in [
        ("started", json!("/work/started")),
        ("deleted", Value::Null),
    ] {
        let mut args = findings();
        args["chatId"] = json!(chat);
        let shown = Tool::ResultShow.run(&svc, &ctx, args).await.unwrap();
        assert_eq!(shown, json!({ "shown": "findings", "folder": folder }));
    }
}
