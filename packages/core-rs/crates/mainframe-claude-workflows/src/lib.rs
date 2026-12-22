//! The Claude CLI `/workflows` run store.
//!
//! Holds the daemon's per-chat view of a `/workflows` script run: seeded from
//! `task_started`, kept live by `task_progress` snapshots and reconciled
//! against the on-disk `workflows/<runId>.json` record once the run goes terminal.

#![forbid(unsafe_code)]

pub mod agent_files;
pub mod bridge;
mod fields;
mod journal;
pub mod merge;
pub mod reconcile;
pub mod record;
pub mod snapshot;
pub mod status;
pub mod store;
