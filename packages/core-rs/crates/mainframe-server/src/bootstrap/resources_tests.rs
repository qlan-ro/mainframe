use super::*;
use mainframe_db::DatabaseManager;

#[tokio::test]
async fn boot_restores_the_push_tokens_saved_before_a_restart() {
    let db = Db::spawn(|| DatabaseManager::open(std::path::Path::new(":memory:"))).unwrap();
    db.call(|db| {
        db.devices.add("phone", "Phone")?;
        db.devices.set_push_token("phone", "ExponentPushToken[a]")
    })
    .await
    .unwrap();

    assert!(push_service(&db).await.has_registered_devices());
}
