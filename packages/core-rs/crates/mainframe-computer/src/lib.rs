//! The daemon's side of Computer Use: a client for the signed macOS helper
//! that owns the permissions, asks the person and touches the screen.
//!
//! The daemon only asks. Nothing here can create or widen a grant: one exists
//! only as the helper's answer to [`ComputerUse::request_app`], is bound to
//! the asking chat's process, and ends with it, with the connection, or with a
//! Stop. Protocol: `docs/guides/computer-use-protocol.md`.
#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    allow(
        clippy::unwrap_used,
        clippy::expect_used,
        reason = "Test assertions and scenarios"
    )
)]

mod always;
mod ask;
pub mod blocked;
mod config;
mod connect;
mod error;
mod events;
#[cfg(any(test, feature = "test-support"))]
pub mod fake;
pub mod frame;
mod link;
mod loan;
pub mod peer;
pub mod protocol;
mod rows;
mod service;
mod session;
#[cfg(all(
    target_os = "macos",
    any(test, not(feature = "development-accepts-any-helper"))
))]
mod signature;
mod state;
mod switch;
mod view;

pub use config::{
    Change, ComputerConfig, OnChange, SETTING_CATEGORY, SETTING_KEY, SETTING_MODEL_KEY, Timing,
};
pub use error::ComputerError;
pub use loan::{Actor, GoalOver, Provider};
pub use service::ComputerUse;
pub use session::AppRequest;
pub use view::{Acted, NAMED_KEYS, Seen};

#[cfg(test)]
mod tests;
