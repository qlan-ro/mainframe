#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    allow(clippy::unwrap_used, reason = "Test fixtures and assertions")
)]
mod device;
mod invitation;
mod removal;
mod socket;
pub mod transcript;
mod transfer;
mod trust;

pub use device::Device;
pub use invitation::{Invitation, Invited, Reply};
pub use removal::Trusted;
use serde::{Deserialize, Serialize};
pub use socket::{Channel, UNVERIFIED};
pub use transfer::MAX_TRANSFER;
pub use trust::Unverified;

#[derive(thiserror::Error, Debug)]
pub enum Error {
    #[error("Compare the code with your teammate and confirm their device first.")]
    Unverified(Box<Refusal>),
    #[error("Your teammate has to confirm this device first.")]
    WaitingForOwner(Box<Refusal>),
    #[error("This link does not match the person who sent it. Ask them for a new invitation.")]
    Invitation,
    #[error("This device is not waiting for confirmation.")]
    NotWaiting,
    #[error("Could not verify the other device.")]
    Identity,
    #[error("The encrypted connection closed.")]
    Closed,
    #[error("The other device refused the connection.")]
    Refused,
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

/// Why a stream did not open, with the code both people compare.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Refusal {
    pub code: String,
    pub peer: Peer,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PeerIds {
    pub user_id: String,
    pub membership_id: String,
}

/// The unit of trust: a key counts only together with the user and membership it was confirmed for.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord)]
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
    /// The other device's invitation proof, relayed by Cloud without understanding it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub introduction: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Side {
    Owner,
    Viewer,
}

impl Binding {
    /// This device's end of the stream, then the other one.
    pub(crate) fn ends(&self, side: Side) -> (&Peer, &Peer) {
        match side {
            Side::Owner => (&self.owner, &self.viewer),
            Side::Viewer => (&self.viewer, &self.owner),
        }
    }
}
