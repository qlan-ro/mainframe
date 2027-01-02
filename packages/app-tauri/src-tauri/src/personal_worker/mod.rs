//! Workers over SSH, installed in the person's own login on a Linux server they
//! already trust, one retryable step at a time. A personal worker (J27) is
//! forwarded to this Mac and needs no Cloud. A project worker runs behind the
//! worker gateway instead. See `commands` for the renderer contract.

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
mod service_workspace;
mod session;
mod site;
mod ssh;
mod store;
mod target;

pub use commands::{init, PersonalWorkers};
#[cfg(test)]
pub(crate) use ports::Master;
pub(crate) use session::Sessions;
#[cfg(test)]
pub(crate) use store::random_hex;
pub(crate) use store::replace_file;

#[cfg(test)]
mod provider_fakes;
#[cfg(test)]
mod service_fakes;
#[cfg(test)]
mod service_harness;
#[cfg(test)]
mod service_providers_tests;
#[cfg(test)]
mod service_tests;
#[cfg(test)]
mod service_workspace_tests;
