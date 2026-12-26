#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::rc::Rc;

use mainframe_db::DevicesRepository;
use mainframe_db::migrations::{LATEST_VERSION, run_migrations};

use crate::support::memory_db;

#[test]
fn re_pairing_keeps_created_at_and_returns_a_new_auth_epoch() {
    let (db, _) = memory_db();
    let devices = &db.devices;
    devices.add("mobile-1", "My iPhone").unwrap();
    devices.update_last_seen("mobile-1").unwrap();
    let first = devices.get_all().unwrap()[0].clone();
    assert!(first.last_seen.is_some_and(|s| !s.is_empty()), "last_seen");

    devices.add("mobile-1", "Renamed iPhone").unwrap();
    let second = devices.get_all().unwrap()[0].clone();
    assert_eq!(second.created_at, first.created_at);
    assert_eq!(second.device_name, "Renamed iPhone");

    let before = devices.renew_auth_epoch("mobile-1").unwrap();
    let epoch = devices.renew_auth_epoch("mobile-1").unwrap();
    assert_ne!(epoch, before);
    let found = devices.find_by_device_id("mobile-1").unwrap().unwrap();
    assert_eq!(found.auth_epoch, epoch);
    assert_eq!(devices.renew_auth_epoch("ghost").unwrap(), 0, "unknown");
}

#[test]
fn a_device_removed_before_the_upgrade_never_gets_an_old_epoch_back() {
    let db = rusqlite::Connection::open_in_memory().unwrap();
    run_migrations(&db, 88).unwrap();
    db.execute_batch(
        "INSERT INTO devices (device_id, device_name, created_at, auth_epoch)
             VALUES ('kept', 'Phone', '2001-01-01', 3), ('gone', 'Phone', '2001-01-01', 3);
         DELETE FROM devices WHERE device_id = 'gone';",
    )
    .unwrap();
    run_migrations(&db, LATEST_VERSION).unwrap();
    let devices = DevicesRepository::new(Rc::new(db));

    let kept = devices.find_by_device_id("kept").unwrap().unwrap();
    assert_eq!(kept.auth_epoch, 3, "a paired phone stays paired");
    for _ in 0..20 {
        devices.add("gone", "Phone").unwrap();
        assert!(devices.renew_auth_epoch("gone").unwrap() > 1_000_000);
        devices.remove("gone").unwrap();
    }
}

#[test]
fn push_tokens_outlive_re_pairing_and_go_with_the_device() {
    let (db, _) = memory_db();
    let devices = &db.devices;
    devices.add("phone", "Phone").unwrap();
    devices.add("tablet", "Tablet").unwrap();
    assert!(
        devices
            .set_push_token("phone", "ExponentPushToken[a]")
            .unwrap()
    );
    assert!(
        !devices
            .set_push_token("ghost", "ExponentPushToken[b]")
            .unwrap(),
        "unpaired"
    );

    devices.add("phone", "Renamed phone").unwrap();
    let tokens = devices.push_tokens().unwrap();
    assert_eq!(
        tokens,
        [("phone".to_string(), "ExponentPushToken[a]".to_string())]
    );

    devices.remove("phone").unwrap();
    assert!(devices.push_tokens().unwrap().is_empty());
}
