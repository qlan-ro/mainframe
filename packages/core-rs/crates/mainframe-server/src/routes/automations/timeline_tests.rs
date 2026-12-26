//! Step results in the run view, and the long ones read whole.

use serde_json::{Value, json};

use super::run_until;
use crate::routes::automations::timeline::output_preview;
use crate::routes::automations_test_support::{AutomationsHarness, automations_ctx, notify_body};

#[test]
fn an_output_preview_over_32k_is_a_marker_instead_of_partial_json() {
    let preview = |text: &str| output_preview(json!({ "out": text }).as_object());
    assert_eq!(output_preview(None), None);
    assert_eq!(preview("x").unwrap(), r#"{"out":"x"}"#);
    let blob = "y".repeat(40 * 1024);
    assert_eq!(preview(&blob).unwrap(), "[truncated — 40970 bytes]");
}

/// Runs one `files.read` of `bytes` bytes and returns the run.
async fn read_file_run(h: &AutomationsHarness, bytes: usize) -> String {
    let file = h._dir.path().join(format!("{bytes}.txt"));
    std::fs::write(&file, "y".repeat(bytes)).unwrap();
    let mut body = notify_body("Read", json!([]));
    body["definition"]["steps"] = json!([
        { "id": "f1", "kind": "run_action", "actionId": "files.read", "params": { "path": [file] } }
    ]);
    let id = h.create(body).await;
    run_until(h, &id, "succeeded").await
}

#[tokio::test]
async fn a_result_too_long_for_the_timeline_is_read_whole_up_to_a_limit() {
    let h = automations_ctx().await;
    let run = read_file_run(&h, 40 * 1024).await;
    let view = format!("GET /api/automation-runs/{run}");
    let preview = h.client.data(&view, "").await["timeline"][0]["outputPreview"].clone();
    assert!(preview.as_str().unwrap().starts_with("[truncated"));
    let whole = h.client.data(&format!("{view}/output?step=f1"), "").await;
    let whole: Value = serde_json::from_str(whole["output"].as_str().unwrap()).unwrap();
    assert!(whole.to_string().contains(&"y".repeat(40 * 1024)));

    let huge = read_file_run(&h, 1024 * 1024 + 1).await;
    let refused = format!(
        "GET /api/automation-runs/{huge}/output?step=f1 | | \
         This result is 1.1 MB. Results over 1 MB can’t be shown here."
    );
    h.client.assert_refused(413, &refused).await;
    let missing = format!(
        "GET /api/automation-runs/ghost/output?step=f1 | | run not found
        GET /api/automation-runs/{run}/output?step=nope | | This step has no result."
    );
    h.client.assert_refused(404, &missing).await;
}
