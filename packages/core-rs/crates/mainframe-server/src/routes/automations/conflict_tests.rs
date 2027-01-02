use super::{automations_ctx, json, notify_body};

#[tokio::test]
async fn stale_automation_saves_cannot_replace_a_newer_edit() {
    let h = automations_ctx().await;
    let id = h.create(notify_body("Original", json!([]))).await;
    let put = format!("PUT /api/automations/{id}");
    let get = format!("GET /api/automations/{id}");
    let opened = h.client.data(&get, "").await;
    let mut edit = notify_body("First edit", json!([]));
    edit["expectedUpdatedAt"] = opened["updatedAt"].clone();
    let saved = h.client.data(&put, edit.clone()).await;
    edit["name"] = json!("Second edit");
    assert_eq!(h.client.send(&put, edit.clone()).await.0, 409);
    assert_eq!(h.client.data(&get, "").await["name"], "First edit");
    edit["expectedUpdatedAt"] = saved["updatedAt"].clone();
    assert_eq!(h.client.data(&put, edit).await["name"], "Second edit");
}

#[tokio::test]
async fn an_unversioned_edit_cannot_overwrite_an_automation() {
    let h = automations_ctx().await;
    let id = h.create(notify_body("Original", json!([]))).await;
    let put = format!("PUT /api/automations/{id}");
    let edit = notify_body("Unversioned", json!([]));
    let (status, _) = h.client.send(&put, edit).await;
    assert_eq!(status, 400);
    let get = format!("GET /api/automations/{id}");
    assert_eq!(h.client.data(&get, "").await["name"], "Original");
}
