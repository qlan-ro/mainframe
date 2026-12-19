//! Personal worker over SSH (J27): install, start and connect the person's own
//! Mainframe daemon in their own login on a Linux server they already trust,
//! without Mainframe Cloud. See `commands` for the renderer contract.

pub mod commands;
mod connect;
mod error;
mod install;
mod ports;
mod release;
mod remote;
mod service;
mod session;
mod ssh;
mod store;
mod target;

pub use commands::{init, PersonalWorkers};

#[cfg(test)]
mod service_fakes;
#[cfg(test)]
mod service_tests;
