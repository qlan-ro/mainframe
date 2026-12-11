#[test]
fn a_committed_transaction_persists_and_a_failed_one_rolls_back_every_key() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("settings.db");
    {
        let db = crate::DatabaseManager::open(&path).unwrap();
        db.settings
            .transaction(|s| s.set("general", "worktreeDir", "original"))
            .unwrap();
    }
    let db = crate::DatabaseManager::open(&path).unwrap();
    let read = |key| db.settings.get("general", key).unwrap();
    assert_eq!(read("worktreeDir").as_deref(), Some("original"));

    db.settings.db.execute_batch("CREATE TRIGGER reject_idle BEFORE INSERT ON settings WHEN NEW.key = 'idleCompaction.enabled' BEGIN SELECT RAISE(ABORT,'test failure'); END;").unwrap();
    let result = db.settings.transaction(|settings| {
        settings.set("general", "worktreeDir", "changed")?;
        settings.set("general", "idleCompaction.enabled", "true")
    });
    assert!(result.is_err());
    assert_eq!(read("worktreeDir").as_deref(), Some("original"));
    assert_eq!(read("idleCompaction.enabled"), None);
}
