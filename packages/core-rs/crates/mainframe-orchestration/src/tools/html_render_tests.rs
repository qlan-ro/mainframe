use serde_json::json;

use super::*;
use crate::errors::ErrorCode;
use crate::input::golden::{fixture_keys, schema_properties};
use crate::test_support::{FakePort, FakePreviews, call_ctx, service_with_stores};
use crate::test_tasks::FakeTasks;

fn working_port(ids: &[&str]) -> FakePort {
    let port = FakePort::new();
    for id in ids {
        let mut chat = port.add_chat(id);
        chat.working = true;
        port.put(chat);
    }
    port
}

#[test]
fn schema_matches_the_input_struct() {
    let accept = json!({ "html": "<p>x</p>", "title": "Chart" });
    assert_eq!(
        schema_properties(&definition().input_schema),
        fixture_keys(&accept)
    );
    assert!(parse_args::<Input>(accept).is_ok());
    assert!(parse_args::<Input>(json!({ "html": "<p>x</p>", "url": "x" })).is_err());
    assert!(parse_args::<Input>(json!({ "html": "  " })).is_err());
    assert!(parse_args::<Input>(json!({ "html": "x", "title": "t".repeat(121) })).is_err());
}

#[test]
fn ids_depend_on_chat_call_title_and_content() {
    let id = preview_id("a", "c1", Some("t"), "<p>x</p>");
    assert!(id.starts_with("hp_") && id.len() == 35);
    assert_eq!(id, preview_id("a", "c1", Some("t"), "<p>x</p>"));
    assert_ne!(id, preview_id("b", "c1", Some("t"), "<p>x</p>"));
    assert_ne!(id, preview_id("a", "c2", Some("t"), "<p>x</p>"));
    assert_ne!(id, preview_id("a", "c1", None, "<p>x</p>"));
    assert_ne!(id, preview_id("a", "c1", Some("t"), "<p>y</p>"));
    // Field boundaries are part of the digest.
    assert_ne!(
        preview_id("ab", "c", None, "d"),
        preview_id("a", "bc", None, "d")
    );
}

#[tokio::test]
async fn publishes_a_preview_owned_by_the_calling_chat() {
    let previews = FakePreviews::default();
    let (svc, ctx) = service_with_stores(
        working_port(&["caller"]),
        FakeTasks::default(),
        previews.clone(),
        "caller",
    );
    let out = run(
        &svc,
        &ctx,
        json!({ "html": "<p>hi</p>", "title": "  Greeting  " }),
    )
    .await
    .unwrap();
    let rows = previews.all();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].chat_id, "caller");
    assert_eq!(rows[0].tool_call_id, "toolu_caller");
    assert_eq!(rows[0].html, "<p>hi</p>");
    assert_eq!(
        out,
        json!({ "previewId": rows[0].id, "title": "Greeting", "bytes": 9 })
    );
}

#[tokio::test]
async fn a_retried_call_returns_the_same_preview_without_a_second_row() {
    let previews = FakePreviews::default();
    let (svc, ctx) = service_with_stores(
        working_port(&["caller"]),
        FakeTasks::default(),
        previews.clone(),
        "caller",
    );
    let args = json!({ "html": "<p>hi</p>" });
    let first = run(&svc, &ctx, args.clone()).await.unwrap();
    let again = run(&svc, &ctx, args).await.unwrap();
    assert_eq!(first, again);
    assert_eq!(previews.all().len(), 1);
}

#[tokio::test]
async fn the_same_document_from_another_chat_gets_its_own_preview() {
    let previews = FakePreviews::default();
    let (svc, ctx) = service_with_stores(
        working_port(&["parent", "child"]),
        FakeTasks::default(),
        previews.clone(),
        "parent",
    );
    let args = json!({ "html": "<p>hi</p>" });
    let parent = run(&svc, &ctx, args.clone()).await.unwrap();
    let child = run(&svc, &call_ctx(&svc, "child"), args).await.unwrap();
    assert_ne!(parent["previewId"], child["previewId"]);
    let owners: Vec<_> = previews.all().into_iter().map(|p| p.chat_id).collect();
    assert_eq!(owners, ["parent", "child"]);
}

#[tokio::test]
async fn each_call_publishes_its_own_preview_and_an_unnamed_call_publishes_none() {
    let previews = FakePreviews::default();
    let (svc, ctx) = service_with_stores(
        working_port(&["caller"]),
        FakeTasks::default(),
        previews.clone(),
        "caller",
    );
    let args = json!({ "html": "<p>hi</p>" });
    let first = run(&svc, &ctx, args.clone()).await.unwrap();
    let second_call = call_ctx(&svc, "caller").with_tool_call(Some("toolu_2".into()));
    let second = run(&svc, &second_call, args.clone()).await.unwrap();
    assert_ne!(first["previewId"], second["previewId"]);
    let calls: Vec<_> = previews.all().into_iter().map(|p| p.tool_call_id).collect();
    assert_eq!(calls, ["toolu_caller", "toolu_2"]);

    // A call can't publish a second, different document.
    let other = run(&svc, &second_call, json!({ "html": "<p>other</p>" }))
        .await
        .unwrap_err();
    assert_eq!(other.code, ErrorCode::InvalidRequest);

    let unnamed = call_ctx(&svc, "caller").with_tool_call(None);
    let err = run(&svc, &unnamed, args).await.unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidRequest);
    assert_eq!(previews.all().len(), 2);
}

#[tokio::test]
async fn refuses_oversized_documents_and_a_full_chat_budget() {
    let previews = FakePreviews::default();
    let (svc, ctx) = service_with_stores(
        working_port(&["caller"]),
        FakeTasks::default(),
        previews.clone(),
        "caller",
    );
    let too_big = "x".repeat(MAX_HTML_PREVIEW_BYTES + 1);
    let err = run(&svc, &ctx, json!({ "html": too_big }))
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidRequest);
    assert!(previews.all().is_empty());

    let page = "x".repeat(MAX_HTML_PREVIEW_BYTES);
    let fits = MAX_HTML_PREVIEW_BYTES_PER_CHAT / MAX_HTML_PREVIEW_BYTES;
    let call = |n: String| call_ctx(&svc, "caller").with_tool_call(Some(format!("toolu_{n}")));
    for n in 0..fits {
        run(&svc, &call(n.to_string()), json!({ "html": page }))
            .await
            .unwrap();
    }
    let err = run(&svc, &call("over".into()), json!({ "html": page }))
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::PreviewLimitExceeded);
    assert_eq!(previews.all().len(), fits);
}

#[tokio::test]
async fn only_a_live_turn_may_publish() {
    let port = FakePort::new();
    port.add_chat("caller");
    let previews = FakePreviews::default();
    let (svc, ctx) = service_with_stores(port, FakeTasks::default(), previews.clone(), "caller");
    let err = run(&svc, &ctx, json!({ "html": "<p>x</p>" }))
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::CallerNotActive);
    assert!(previews.all().is_empty());
}
