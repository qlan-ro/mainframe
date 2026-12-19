//! Personal worker over SSH (J27): install, start and connect the person's own
//! Mainframe daemon in their own login on a Linux server they already trust,
//! without Mainframe Cloud, then set up its AI provider CLIs. See `commands`
//! for the renderer contract.

pub mod commands;
mod connect;
mod error;
mod install;
mod ports;
mod providers;
mod release;
mod remote;
mod service;
mod service_providers;
mod session;
mod ssh;
mod store;
mod target;

pub use commands::{init, PersonalWorkers};

#[cfg(test)]
mod provider_fakes;
#[cfg(test)]
mod service_fakes;
#[cfg(test)]
mod service_providers_tests;
#[cfg(test)]
mod service_tests;
