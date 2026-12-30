//! When-triggers at runtime: the shared best-effort fire path, the 30 s
//! schedule sweep (derived state — no trigger_state table), and the event
//! router + webhook verification. Only the webhook decision types leave the
//! crate; the server's webhook route maps them onto HTTP statuses.

pub(crate) mod completion;
mod failure_notice;
pub(crate) mod fire;
mod missed;
pub(crate) mod router;
pub(crate) mod sweep;
pub(crate) mod webhook;
pub(crate) mod webhook_ingest;

pub(crate) use completion::CompletionEmitter;
pub(crate) use fire::TriggerFirer;
pub(crate) use router::{TriggerRouter, spawn_event_loop};
pub(crate) use sweep::ScheduleSweeper;
pub(crate) use webhook_ingest::WebhookProcessor;
pub use webhook_ingest::{WebhookDecision, WebhookHeaders};

#[cfg(test)]
mod missed_tests;

#[cfg(test)]
mod router_match_tests;

#[cfg(test)]
mod router_tests;

#[cfg(test)]
mod sweep_baseline_tests;

#[cfg(test)]
mod sweep_tests;

#[cfg(test)]
mod webhook_ingest_test_support;

#[cfg(test)]
mod webhook_ingest_tests;

#[cfg(test)]
mod webhook_tests;
