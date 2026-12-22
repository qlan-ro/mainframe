#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support::memory_db;

#[test]
fn re_pairing_keeps_created_at_and_auth_epoch_bumps_return_the_new_value() {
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

    assert_eq!(devices.increment_auth_epoch("mobile-1").unwrap(), 1);
    assert_eq!(devices.increment_auth_epoch("mobile-1").unwrap(), 2);
    let found = devices.find_by_device_id("mobile-1").unwrap().unwrap();
    assert_eq!(found.auth_epoch, 2);
    assert_eq!(devices.increment_auth_epoch("ghost").unwrap(), 0, "unknown");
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
