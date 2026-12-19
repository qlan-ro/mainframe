//! GitHub Issues sync for the todos plugin: the workflow-label denylist, the
//! schema and typed store, the pure reconcile step and the run driver, the
//! pairing flows, the HTTP routes, and the per-field touch map that records
//! local recency without disturbing `todos.updated_at`.

mod in_flight;
pub(crate) mod labels;
pub(crate) mod pairing;
pub(crate) mod reconcile;
pub(crate) mod routes;
pub(crate) mod run;
pub(crate) mod store;
pub(crate) mod touch;

#[cfg(test)]
pub(crate) mod fake_github;

#[cfg(test)]
mod pairing_tests;

#[cfg(test)]
mod publish_tests;

#[cfg(test)]
mod run_race_tests;

#[cfg(test)]
mod run_tests;

#[cfg(test)]
mod sync_table;

#[cfg(test)]
mod sync_tests;

#[cfg(test)]
mod touch_tests;
