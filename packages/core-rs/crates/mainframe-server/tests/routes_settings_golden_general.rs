//! Golden wire tests for the general settings routes: the exact response bytes
//! of GET and of every PUT rejection, plus the exact `settings` rows a PUT leaves
//! behind. Captured from the pre-refactor routes so key names, defaults, enum
//! spellings and error texts cannot drift.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use reqwest::StatusCode;
use serde_json::{Value, json};
use support::settings_http::{OK_EMPTY, expected_rows, get_text, put_text, rows, set_setting};
use support::spawn_test_server;

// ── GET /api/settings/general ────────────────────────────────────────────────

#[tokio::test]
async fn general_get_empty_body_is_the_defaults() {
    let server = spawn_test_server(None).await;
    let (status, body) = get_text(&server, "/api/settings/general").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body,
        concat!(
            r#"{"data":{"autoHtmlPreviews":false,"defaultAdapterId":null,"historyRelease":{"idleMinutes":10},"idleCompaction":{"enabled":false},"#,
            r#""notifications":{"chat":{"attentionRequest":true,"sessionError":true,"taskComplete":true},"#,
            r#""other":{"plugin":true},"permission":{"planApproval":true,"toolRequest":true,"userQuestion":true}},"#,
            r#""updateChannel":"stable","worktreeDir":".worktrees"},"success":true}"#
        )
    );
}

#[tokio::test]
async fn general_get_overlays_stored_values_and_passes_unknown_keys_through() {
    let server = spawn_test_server(None).await;
    set_setting(&server, "general", "worktreeDir", "trees").await;
    set_setting(&server, "general", "updateChannel", "prerelease").await;
    set_setting(&server, "general", "defaultAdapterId", "codex").await;
    set_setting(&server, "general", "titleGeneration.disabled", "true").await;
    set_setting(&server, "general", "historyRelease.idleMinutes", "never").await;
    set_setting(
        &server,
        "general",
        "notifications",
        r#"{"chat":{"taskComplete":false},"permission":{"userQuestion":false},"other":{"plugin":false}}"#,
    )
    .await;
    let (status, body) = get_text(&server, "/api/settings/general").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body,
        concat!(
            r#"{"data":{"autoHtmlPreviews":false,"defaultAdapterId":"codex","historyRelease":{"idleMinutes":null},"idleCompaction":{"enabled":false},"#,
            r#""notifications":{"chat":{"attentionRequest":true,"sessionError":true,"taskComplete":false},"#,
            r#""other":{"plugin":false},"permission":{"planApproval":true,"toolRequest":true,"userQuestion":false}},"#,
            r#""titleGeneration.disabled":"true","updateChannel":"prerelease","worktreeDir":"trees"},"success":true}"#
        )
    );
}

#[tokio::test]
async fn general_get_salvages_each_notification_group_independently() {
    let server = spawn_test_server(None).await;
    // `chat` has an ill-typed known key → that group falls back to defaults;
    // `permission` is valid and unknown keys are ignored; `other` is not an object.
    set_setting(
        &server,
        "general",
        "notifications",
        r#"{"chat":{"taskComplete":"no","sessionError":false},"permission":{"toolRequest":false,"extra":1},"other":7}"#,
    )
    .await;
    let (_, body) = get_text(&server, "/api/settings/general").await;
    let data: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(
        data["data"]["notifications"],
        json!({
            "chat": { "taskComplete": true, "sessionError": true, "attentionRequest": true },
            "permission": { "toolRequest": false, "userQuestion": true, "planApproval": true },
            "other": { "plugin": true }
        })
    );
}

// ── PUT /api/settings/general ────────────────────────────────────────────────

#[tokio::test]
async fn general_put_rejections_have_exact_error_texts() {
    let server = spawn_test_server(None).await;
    let cases = [
        (
            json!([1]),
            r#"{"error":"Invalid request body","success":false}"#,
        ),
        (
            json!({ "worktreeDir": "" }),
            r#"{"error":"Too small: expected string to have >=1 characters, Must be a simple directory name","success":false}"#,
        ),
        (
            json!({ "worktreeDir": "a/b" }),
            r#"{"error":"Must be a simple directory name","success":false}"#,
        ),
        (
            json!({ "updateChannel": "beta" }),
            r#"{"error":"Invalid update channel","success":false}"#,
        ),
        (
            json!({ "updateChannel": "" }),
            r#"{"error":"Invalid update channel","success":false}"#,
        ),
        (
            json!({ "defaultAdapterId": "../x" }),
            r#"{"error":"Invalid adapter id","success":false}"#,
        ),
        (
            json!({ "historyRelease": { "idleMinutes": 0 } }),
            r#"{"error":"historyRelease.idleMinutes must be null or 1 to 1440","success":false}"#,
        ),
        (
            json!({ "historyRelease": {} }),
            r#"{"error":"Invalid request body","success":false}"#,
        ),
        (
            json!({ "notifications": { "permission": { "toolRequest": 1 } } }),
            r#"{"error":"Invalid request body","success":false}"#,
        ),
    ];
    for (body, expected) in cases {
        let (status, text) = put_text(&server, "/api/settings/general", body.clone()).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
        assert_eq!(text, expected, "{body}");
    }
    assert_eq!(rows(&server, "general").await, expected_rows(&[]));
}

#[tokio::test]
async fn general_put_writes_the_exact_rows() {
    let server = spawn_test_server(None).await;
    let patch = json!({
        "worktreeDir": "wt",
        "updateChannel": "prerelease",
        "defaultAdapterId": "claude",
        "autoHtmlPreviews": true,
        "notifications": { "chat": { "sessionError": false }, "other": { "plugin": false } }
    });
    assert_eq!(
        put_text(&server, "/api/settings/general", patch).await,
        (StatusCode::OK, OK_EMPTY.to_string())
    );
    assert_eq!(
        rows(&server, "general").await,
        expected_rows(&[
            ("autoHtmlPreviews", "true"),
            ("defaultAdapterId", "claude"),
            (
                "notifications",
                r#"{"chat":{"taskComplete":true,"sessionError":false,"attentionRequest":true},"permission":{"toolRequest":true,"userQuestion":true,"planApproval":true},"other":{"plugin":false}}"#
            ),
            ("updateChannel", "prerelease"),
            ("worktreeDir", "wt"),
        ])
    );

    // Writing the defaults back deletes the rows; explicit null clears the adapter.
    let reset = json!({
        "worktreeDir": ".worktrees",
        "updateChannel": "stable",
        "defaultAdapterId": null,
        "autoHtmlPreviews": false,
    });
    assert_eq!(
        put_text(&server, "/api/settings/general", reset).await,
        (StatusCode::OK, OK_EMPTY.to_string())
    );
    assert_eq!(
        rows(&server, "general").await,
        expected_rows(&[(
            "notifications",
            r#"{"chat":{"taskComplete":true,"sessionError":false,"attentionRequest":true},"permission":{"toolRequest":true,"userQuestion":true,"planApproval":true},"other":{"plugin":false}}"#
        )])
    );
}

// ── behaviour pinned after the settings consolidation ────────────────────────

#[tokio::test]
async fn general_get_reports_the_default_channel_for_an_unknown_stored_one() {
    let server = spawn_test_server(None).await;
    set_setting(&server, "general", "updateChannel", "nightly").await;
    let (_, body) = get_text(&server, "/api/settings/general").await;
    let data: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(data["data"]["updateChannel"], "stable");
}

#[tokio::test]
async fn general_get_drops_a_notification_group_with_a_null_or_non_object_value() {
    let server = spawn_test_server(None).await;
    set_setting(
        &server,
        "general",
        "notifications",
        r#"{"chat":{"taskComplete":null,"sessionError":false},"permission":[false],"other":{"plugin":false}}"#,
    )
    .await;
    let (_, body) = get_text(&server, "/api/settings/general").await;
    let data: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(
        data["data"]["notifications"],
        json!({
            "chat": { "taskComplete": true, "sessionError": true, "attentionRequest": true },
            "permission": { "toolRequest": true, "userQuestion": true, "planApproval": true },
            "other": { "plugin": false }
        })
    );
}

#[tokio::test]
async fn general_put_rejects_a_null_notification_leaf() {
    let server = spawn_test_server(None).await;
    let (status, text) = put_text(
        &server,
        "/api/settings/general",
        json!({ "notifications": { "chat": { "taskComplete": null } } }),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(text, r#"{"error":"Invalid request body","success":false}"#);
    assert_eq!(rows(&server, "general").await, expected_rows(&[]));
}

#[tokio::test]
async fn general_put_stores_the_history_release_and_deletes_the_default() {
    let server = spawn_test_server(None).await;
    for (minutes, stored) in [
        (json!(30), Some("30")),
        (json!(null), Some("never")),
        (json!(10), None),
    ] {
        let patch = json!({ "historyRelease": { "idleMinutes": minutes } });
        assert_eq!(
            put_text(&server, "/api/settings/general", patch).await,
            (StatusCode::OK, OK_EMPTY.to_string())
        );
        let expected: Vec<(&str, &str)> = stored
            .map(|value| vec![("historyRelease.idleMinutes", value)])
            .unwrap_or_default();
        assert_eq!(rows(&server, "general").await, expected_rows(&expected));
    }
}
