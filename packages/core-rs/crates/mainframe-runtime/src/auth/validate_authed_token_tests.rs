use super::*;
use crate::auth::token::generate_token;
use mainframe_types::device::Device;
use std::collections::HashMap;

const SECRET: &str = "test-secret";

/// In-memory stand-in for `DevicesRepository` with the `add` +
/// `incrementAuthEpoch` + `findByDeviceId` surface these tests need.
#[derive(Default)]
struct FakeDevices {
    rows: HashMap<String, DeviceRow>,
}

impl FakeDevices {
    fn add(&mut self, device_id: &str, device_name: &str) {
        self.rows.insert(
            device_id.to_string(),
            DeviceRow {
                device: Device {
                    device_id: device_id.to_string(),
                    device_name: device_name.to_string(),
                    created_at: "2026-07-08T00:00:00.000Z".to_string(),
                    last_seen: None,
                },
                auth_epoch: 0,
            },
        );
    }

    fn increment_auth_epoch(&mut self, device_id: &str) -> i64 {
        let row = self.rows.get_mut(device_id).expect("device present");
        row.auth_epoch += 1;
        row.auth_epoch
    }
}

impl DeviceLookup for FakeDevices {
    type Error = std::convert::Infallible;
    fn find_by_device_id(&self, device_id: &str) -> Result<Option<DeviceRow>, Self::Error> {
        Ok(self.rows.get(device_id).cloned())
    }
}

#[test]
fn returns_null_when_payload_has_no_epoch() {
    let mut devices = FakeDevices::default();
    devices.add("mobile-1", "iPhone");
    devices.increment_auth_epoch("mobile-1");
    let token = generate_token(SECRET, "mobile-1", None);
    assert!(
        validate_authed_token(SECRET, &token, &devices)
            .unwrap()
            .is_none()
    );
}
