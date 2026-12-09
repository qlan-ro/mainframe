use super::{Db, notification_config};
use mainframe_db::DatabaseManager;
use mainframe_types::settings::NotificationConfig;

fn open_in_memory() -> Db {
    Db::spawn(|| DatabaseManager::open(std::path::Path::new(":memory:"))).unwrap()
}

#[tokio::test]
async fn notification_config_parses_the_stored_row() {
    let db = open_in_memory();
    assert_eq!(
        notification_config(&db).await,
        NotificationConfig::default()
    );
    db.call(|d| {
        d.settings.set(
            "general",
            "notifications",
            r#"{"chat":{"sessionError":false},"other":{"plugin":false}}"#,
        )
    })
    .await
    .unwrap();
    let cfg = notification_config(&db).await;
    assert!(!cfg.chat.session_error);
    assert!(!cfg.other.plugin);
    assert!(cfg.chat.task_complete);
    assert!(cfg.permission.tool_request);
}

#[tokio::test]
async fn notification_config_defaults_when_the_store_fails() {
    let db = open_in_memory();
    db.call(|d| Ok(d.connection().execute_batch("DROP TABLE settings")?))
        .await
        .unwrap();
    assert_eq!(
        notification_config(&db).await,
        NotificationConfig::default()
    );
}

#[tokio::test]
async fn spawn_surfaces_open_errors() {
    // An unwriteable path makes DatabaseManager::open fail; spawn returns Err.
    let result = Db::spawn(|| {
        DatabaseManager::open(std::path::Path::new(
            "/nonexistent-dir-xyz/nested/mainframe.db",
        ))
    });
    assert!(result.is_err());
}
