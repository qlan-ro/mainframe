use serde_json::json;

use crate::routes::automations_test_support::{automations_ctx, notify_body};

#[tokio::test]
async fn what_an_automation_missed_is_news_until_it_is_seen() {
    let h = automations_ctx().await;
    let id = h.create(notify_body("Back up", json!([]))).await;
    let now = mainframe_types::time::now_ms();
    let path = h._dir.path().join("automations.db");
    let missed = "UPDATE automations SET missed_at = ?1, missed_reason = 'asleep'";
    let db = rusqlite::Connection::open(path).unwrap();
    db.execute(missed, [now]).unwrap();

    let told = h.client.data("GET /api/automation-news", "").await;
    assert_eq!(told["waiting"], json!([]));
    let row = json!({
        "kind": "missed", "automationId": id, "automationName": "Back up",
        "projectId": null, "at": now, "reason": "asleep",
    });
    assert_eq!(told["news"], json!([row]));

    let seen = format!("POST /api/automations/{id}/news-seen");
    assert_eq!(h.client.send(&seen, "").await.0, 200);
    let told = h.client.data("GET /api/automation-news", "").await;
    assert_eq!(told["news"], json!([]));
}
