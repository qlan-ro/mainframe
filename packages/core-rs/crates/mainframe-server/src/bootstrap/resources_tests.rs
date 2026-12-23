use super::*;
use mainframe_db::DatabaseManager;
use mainframe_services::push::{PushMessage, PushPriority};

#[tokio::test]
async fn boot_restores_the_saved_push_tokens_and_names_the_worker_in_every_push() {
    let db = Db::spawn(|| DatabaseManager::open(std::path::Path::new(":memory:"))).unwrap();
    db.call(|db| {
        db.devices.add("phone", "Phone")?;
        db.devices.set_push_token("phone", "ExponentPushToken[a]")
    })
    .await
    .unwrap();

    let expo = wiremock::MockServer::start().await;
    let push = push_service(&db, PushService::with_url(expo.uri())).await;
    let data = serde_json::json!({ "chatId": "c1" });
    push.send_push(PushMessage {
        title: "Done".into(),
        body: String::new(),
        data,
        priority: PushPriority::Default,
    })
    .await;
    let sent = expo.received_requests().await.unwrap();
    let sent: serde_json::Value = sent[0].body_json().unwrap();
    let id = db.call(|db| db.project_bots.consult_origin()).await;
    assert_eq!(sent[0]["to"], "ExponentPushToken[a]");
    assert_eq!(sent[0]["data"]["workerId"], id.unwrap());
}
