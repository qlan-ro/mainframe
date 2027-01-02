//! Where a daemon keeps its files and which auth secret it uses: defaults, then
//! `config.json`, then its environment. The daemon and the desktop shell that
//! starts it both use this, so it stays small and only reads.
//!
//! The environment is passed in as `env`, because the shell asks about the
//! daemon's, which is not its own.

#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    allow(
        clippy::unwrap_used,
        clippy::expect_used,
        reason = "Test assertions and scenarios"
    )
)]

use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

pub const CONFIG_FILE: &str = "config.json";

/// Default daemon HTTP/WS port.
pub const DEFAULT_PORT: u16 = 31415;

/// The merged daemon configuration, persisted as `config.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MainframeConfig {
    pub port: u16,
    pub data_dir: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tunnel: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tunnel_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tunnel_token: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auth_secret: Option<String>,
}

/// Any subset of [`MainframeConfig`], from `config.json`, env overrides, or a
/// save. Unknown fields are tolerated. A file with a field of the wrong type,
/// such as an out-of-range `port`, does not parse.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartialMainframeConfig {
    pub port: Option<u16>,
    pub data_dir: Option<String>,
    pub tunnel: Option<bool>,
    pub tunnel_url: Option<String>,
    pub tunnel_token: Option<String>,
    pub auth_secret: Option<String>,
}

/// The `env` of this process itself.
pub fn process_env(key: &str) -> Option<String> {
    std::env::var(key).ok()
}

/// `~/.mainframe` — the default data directory.
pub fn default_data_dir(env: impl Fn(&str) -> Option<String>) -> PathBuf {
    let named = env("HOME").filter(|home| cfg!(unix) && !home.is_empty());
    let home = named.map(PathBuf::from).or_else(dirs::home_dir);
    home.unwrap_or_else(|| PathBuf::from("."))
        .join(".mainframe")
}

/// `$MAINFRAME_DATA_DIR` or `~/.mainframe`: where `config.json` is, whatever
/// `dataDir` it names.
pub fn config_dir(env: impl Fn(&str) -> Option<String>) -> PathBuf {
    env("MAINFRAME_DATA_DIR")
        .filter(|dir| !dir.is_empty())
        .map_or_else(|| default_data_dir(&env), PathBuf::from)
}

/// The merged config of a daemon that reads its `config.json` in `dir`.
pub fn load(dir: &Path, env: impl Fn(&str) -> Option<String>) -> MainframeConfig {
    let defaults = MainframeConfig {
        port: DEFAULT_PORT,
        data_dir: default_data_dir(&env).to_string_lossy().into_owned(),
        tunnel: None,
        tunnel_url: None,
        tunnel_token: None,
        auth_secret: None,
    };
    merge(defaults, [read_file(dir), env_overrides(&env)])
}

/// The auth secret: `AUTH_TOKEN_SECRET`, else `config.authSecret`. An empty
/// value counts as unset: HMAC accepts an empty key, and anyone could then
/// forge a device token.
pub fn auth_secret(
    config: &MainframeConfig,
    env: impl Fn(&str) -> Option<String>,
) -> Option<String> {
    let usable = |secret: &String| !secret.is_empty();
    env("AUTH_TOKEN_SECRET")
        .filter(usable)
        .or_else(|| config.auth_secret.clone().filter(usable))
}

/// Where `error` is in the file. Its own text can quote a value, such as a
/// secret written without quotes.
pub fn describe_parse_error(error: &serde_json::Error) -> String {
    let kind = error.classify();
    format!(
        "{kind:?} error at line {} column {}",
        error.line(),
        error.column()
    )
}

/// Parses a `DAEMON_PORT` value: only a positive, in-range integer overrides the
/// default.
fn port_override(raw: &str) -> Option<u16> {
    raw.trim().parse::<u16>().ok().filter(|port| *port > 0)
}

fn env_overrides(env: impl Fn(&str) -> Option<String>) -> PartialMainframeConfig {
    let set = |key: &str| env(key).filter(|value| !value.is_empty());
    PartialMainframeConfig {
        port: env("DAEMON_PORT").and_then(|raw| port_override(&raw)),
        data_dir: set("MAINFRAME_DATA_DIR"),
        tunnel: (env("TUNNEL").as_deref() == Some("true")).then_some(true),
        tunnel_url: set("TUNNEL_URL"),
        tunnel_token: set("TUNNEL_TOKEN"),
        auth_secret: None,
    }
}

/// Later sources override earlier ones, field by field.
fn merge(defaults: MainframeConfig, sources: [PartialMainframeConfig; 2]) -> MainframeConfig {
    sources
        .into_iter()
        .fold(defaults, |config, source| MainframeConfig {
            port: source.port.unwrap_or(config.port),
            // A blank `dataDir` would become a relative path; treat it as unset,
            // like an empty `$MAINFRAME_DATA_DIR`.
            data_dir: source
                .data_dir
                .filter(|dir| !dir.trim().is_empty())
                .unwrap_or(config.data_dir),
            tunnel: source.tunnel.or(config.tunnel),
            tunnel_url: source.tunnel_url.or(config.tunnel_url),
            tunnel_token: source.tunnel_token.or(config.tunnel_token),
            auth_secret: source.auth_secret.or(config.auth_secret),
        })
}

/// The `config.json` overlay in `dir`; a missing, unreadable, or malformed file
/// contributes nothing.
fn read_file(dir: &Path) -> PartialMainframeConfig {
    let path = dir.join(CONFIG_FILE);
    let content = match fs::read(&path) {
        Ok(content) => content,
        Err(error) => {
            if error.kind() != io::ErrorKind::NotFound {
                tracing::warn!(%error, path = %path.display(), "config file unreadable, using defaults");
            }
            return PartialMainframeConfig::default();
        }
    };
    serde_json::from_slice(&content).unwrap_or_else(|error| {
        let error = describe_parse_error(&error);
        tracing::warn!(%error, path = %path.display(), "config file malformed, using defaults");
        PartialMainframeConfig::default()
    })
}

#[cfg(test)]
mod tests;
