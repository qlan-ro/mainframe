//! Quota notification mapping tests.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::common;

use common::Recorder;
use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
use serde_json::json;

fn state() -> CodexSessionState {
    CodexSessionState {
        thread_id: Some("t1".to_string()),
        ..Default::default()
    }
}

#[test]
fn emits_a_normalized_provider_quota_via_on_provider_quota() {
    let rec = Recorder::new();
    let sink = rec.sink();
    let mut state = state();

    handle_notification(
        "account/rateLimits/updated",
        &json!({
            "rateLimits": {
                "limitId": "codex",
                "limitName": null,
                "primary": { "usedPercent": 22, "windowDurationMins": 10080, "resetsAt": 1_784_845_911 },
                "secondary": null,
            }
        }),
        &sink,
        &mut state,
    );

    let quotas = rec.provider_quotas();
    assert_eq!(quotas.len(), 1);
    let (adapter_id, quota) = &quotas[0];
    assert_eq!(adapter_id, "codex");
    let weekly = quota.weekly.as_ref().unwrap();
    assert_eq!(weekly.used_percent, 22.0);
    assert_eq!(weekly.resets_at, Some(1_784_845_911_000));
}

#[test]
fn ignores_a_snapshot_from_a_bucket_other_than_the_plan() {
    let rec = Recorder::new();
    let sink = rec.sink();
    let mut state = state();

    handle_notification(
        "account/rateLimits/updated",
        &json!({
            "rateLimits": {
                "limitId": "premium",
                "limitName": null,
                "primary": { "usedPercent": 100, "windowDurationMins": 300, "resetsAt": 1_784_845_911 },
                "secondary": null,
            }
        }),
        &sink,
        &mut state,
    );

    assert!(rec.provider_quotas().is_empty());
}
