//! ACP session config options on the facade. A session's options are built
//! from the chat's stored choices, its adapter catalog and the tuning the
//! session runs with (`snapshot.rs`); `session/set_config_option` changes
//! them through the same `ChatManager` paths the REST config and tuning
//! routes use (`apply.rs`); every connection where the session is active
//! receives each new list once (`feed.rs`), whether the change came over
//! ACP or not (`watch.rs`).

mod apply;
mod cli_read;
mod feed;
mod set;
mod snapshot;
mod watch;

pub(crate) use feed::{ConfigFeed, SetupGuard, inject, setup_options, setup_reply};
pub(super) use set::start_set;
pub(crate) use watch::spawn_watch;
