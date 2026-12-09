use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub device_id: String,
    pub device_name: String,
    pub created_at: String,
    pub last_seen: Option<String>,
}

/// `DeviceRow extends Device` — `#[serde(flatten)]` reproduces the inline fields
/// (deviceId, deviceName, createdAt, lastSeen) followed by `authEpoch`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceRow {
    #[serde(flatten)]
    pub device: Device,
    pub auth_epoch: i64,
}
