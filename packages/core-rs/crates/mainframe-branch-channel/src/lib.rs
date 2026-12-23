#![forbid(unsafe_code)]
mod device;
mod socket;
pub mod transcript;
mod transfer;

pub use device::Device;
use serde::{Deserialize, Serialize};
pub use socket::Channel;
pub use transfer::MAX_TRANSFER;

#[derive(thiserror::Error, Debug)]
pub enum Error {
    #[error("The device key changed. Verify the new key with your teammate before sharing again.")]
    KeyChanged,
    #[error("Could not verify the other device.")]
    Identity,
    #[error("The encrypted connection closed.")]
    Closed,
    #[error("The transfer is too large or incomplete.")]
    Size,
    #[error("Could not read or write local data.")]
    Storage(#[from] std::io::Error),
    #[error("Invalid stream data.")]
    Protocol,
}

impl From<snow::Error> for Error {
    fn from(_: snow::Error) -> Self {
        Self::Identity
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Peer {
    pub membership_id: String,
    pub user_id: String,
    pub public_key: String,
}

#[derive(Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Share,
    Handoff,
}

#[derive(Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Binding {
    pub kind: Kind,
    pub project_id: String,
    pub resource_id: String,
    pub source_id: String,
    pub revision: String,
    pub owner: Peer,
    pub viewer: Peer,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Grant {
    pub connection_id: String,
    pub ticket: String,
    pub binding: Binding,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Owner,
    Viewer,
}
