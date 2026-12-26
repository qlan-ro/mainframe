//! Seven-fixture conformance suite + durability/cancel matrix. Each canonical fixture runs
//! end-to-end through the `AutomationsEngine` facade with recording fakes; assertions target the
//! behaviors the contract names per fixture. One integration target keeps the harness compiled
//! once; the scenario modules live under `conformance/`.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::too_many_lines,
    reason = "Test assertions and scenarios"
)]

#[path = "conformance/fake_actions.rs"]
mod fake_actions;

#[path = "conformance/harness.rs"]
mod harness;

#[path = "conformance/health_log.rs"]
mod health_log;

#[path = "conformance/standup.rs"]
mod standup;

#[path = "conformance/pr_review.rs"]
mod pr_review;

#[path = "conformance/pr_sweep.rs"]
mod pr_sweep;

#[path = "conformance/ship_work.rs"]
mod ship_work;

#[path = "conformance/feature_spike.rs"]
mod feature_spike;

#[path = "conformance/release_digest.rs"]
mod release_digest;

#[path = "conformance/restart.rs"]
mod restart;

#[path = "conformance/cancel.rs"]
mod cancel;

#[path = "conformance/wait.rs"]
mod wait;

#[path = "conformance/hold.rs"]
mod hold;
