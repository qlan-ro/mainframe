//! Automations v2 engine: When-triggers + linear Do-steps, executed over
//! trait ports. The wire contract is defined by the TypeScript types in
//! `packages/types/src/automation.ts` and the fixtures in
//! `packages/types/fixtures/automations`.
#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    allow(
        clippy::too_many_lines,
        clippy::unwrap_used,
        clippy::expect_used,
        reason = "Test assertions and scenarios"
    )
)]

/// The `User-Agent` every outbound request from this crate carries. GitHub's
/// REST API answers 403 "Request forbidden by administrative rules" to any
/// request without one, and reqwest sends none by default. No version suffix:
/// the Rust crates are all pinned at the workspace's placeholder `0.0.0`, so
/// one would advertise a number that never moves.
pub use mainframe_github::USER_AGENT;

pub mod actions;
pub mod credentials;
pub mod domain;
pub(crate) mod engine;
pub mod error;
pub mod interactions;
pub mod ports;
pub(crate) mod scheduler;
pub(crate) mod service;
pub mod store;
#[cfg(any(test, feature = "testkit"))]
pub mod testkit;
pub mod tokens;
pub mod triggers;

pub use service::{
    AutomationSummary, AutomationsConfig, AutomationsEngine, AutomationsPorts, EngineError,
    FinishedRun, StartError, WebhookState,
};

#[cfg(test)]
mod credentials_tests;

#[cfg(test)]
mod interactions_tests;

#[cfg(test)]
mod scheduler_tests;
