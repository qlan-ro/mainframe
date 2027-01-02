//! The environment the daemon starts with.

use std::path::Path;
use std::process::Command;

use super::SidecarConfig;

#[derive(Debug, PartialEq, Eq)]
pub(super) enum EnvOverride {
    Set(&'static str, String),
    Remove(&'static str),
}

/// Environment precedence (matching Electron's `startDaemon`):
///   base process env  ←  shell_env overlay  ←  app-owned daemon overrides
pub(super) fn apply(cmd: &mut Command, config: &SidecarConfig) {
    // Command inherits the parent env by default in Rust; no need to rebuild it.
    // 1. Overlay the login-shell env (wins over bare process env).
    for (k, v) in &config.shell_env {
        cmd.env(k, v);
    }

    for env_override in daemon_env_overrides(config.daemon_port, config.data_dir.as_deref()) {
        match env_override {
            EnvOverride::Set(key, value) => {
                cmd.env(key, value);
            }
            EnvOverride::Remove(key) => {
                cmd.env_remove(key);
            }
        }
    }
}

/// What `key` will be for the process `cmd` starts.
pub(super) fn value_for(cmd: &Command, key: &str) -> Option<String> {
    match cmd.get_envs().find(|(name, _)| *name == key) {
        Some((_, value)) => value?.to_str().map(str::to_string),
        None => mainframe_config::process_env(key),
    }
}

pub(super) fn daemon_env_overrides(daemon_port: u16, data_dir: Option<&Path>) -> Vec<EnvOverride> {
    let mut overrides = vec![EnvOverride::Set("DAEMON_PORT", daemon_port.to_string())];

    match data_dir {
        Some(data_dir) => overrides.push(EnvOverride::Set(
            "MAINFRAME_DATA_DIR",
            data_dir.to_string_lossy().into_owned(),
        )),
        None => overrides.push(EnvOverride::Remove("MAINFRAME_DATA_DIR")),
    }

    overrides
}
