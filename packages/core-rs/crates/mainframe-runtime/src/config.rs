//! This daemon's own config: loading and persisting `config.json`, and the
//! 32-byte random-hex auth secret. `mainframe_config` holds the rule for what
//! applies, which the desktop shell shares.
//!
//! The file holds the auth secret and tunnel token, so it is only ever written
//! atomically and owner-only. A save edits the file's own keys: env overrides
//! and defaults stay out of it, and keys this version does not know survive.

use mainframe_config::{CONFIG_FILE, default_data_dir, process_env};
use std::io;
use std::path::{Path, PathBuf};

mod persist;

pub use mainframe_config::{DEFAULT_PORT, MainframeConfig, PartialMainframeConfig};
pub use persist::{disable_tunnel, save_config};

/// A malformed `config.json` is not an error: `get_config` logs it and falls
/// back to defaults.
#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("config I/O error: {0}")]
    Io(#[from] io::Error),
    #[error("config serialize error: {0}")]
    Serialize(#[from] serde_json::Error),
}

/// Returns `$MAINFRAME_DATA_DIR` or `~/.mainframe`, created owner-only if
/// absent.
pub fn get_data_dir() -> Result<PathBuf, ConfigError> {
    let dir = mainframe_config::config_dir(process_env);
    crate::fs::create_private_dir_all(&dir)?;
    Ok(dir)
}

/// Loads the merged config: defaults, then `config.json`, then env overrides.
pub fn get_config() -> Result<MainframeConfig, ConfigError> {
    let dir = get_data_dir()?;
    Ok(mainframe_config::load(&dir, process_env))
}

/// The files one daemon boot reads and writes, resolved from the merged config.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BootPaths {
    /// Where `config.json` is, whatever `dataDir` it names.
    pub config_dir: PathBuf,
    /// The merged `dataDir`: everything the daemon stores lives under it.
    pub data_dir: PathBuf,
    /// `<dataDir>/mainframe.db`.
    pub db_path: PathBuf,
    /// `<config dir>/mainframe.db`: where releases that ignored `dataDir` kept
    /// the database, so it can be moved to `db_path`.
    pub legacy_db_path: PathBuf,
    /// `<dataDir>/logs`, home of the daily `server.<date>.log` files.
    pub log_dir: PathBuf,
}

/// Resolves [`BootPaths`] from the merged config and the directory its
/// `config.json` was read from ([`get_data_dir`]).
pub fn boot_paths(config: &MainframeConfig, config_dir: &Path) -> BootPaths {
    let data_dir = PathBuf::from(&config.data_dir);
    BootPaths {
        config_dir: config_dir.to_path_buf(),
        db_path: data_dir.join("mainframe.db"),
        legacy_db_path: config_dir.join("mainframe.db"),
        log_dir: data_dir.join("logs"),
        data_dir,
    }
}

/// The auth secret: `AUTH_TOKEN_SECRET` env, else `config.authSecret`.
pub fn get_auth_secret() -> Result<Option<String>, ConfigError> {
    Ok(mainframe_config::auth_secret(&get_config()?, process_env))
}

/// `MAINFRAME_STRICT_AUTH=1`: loopback callers need a device token too. Set by
/// the personal worker launcher, whose loopback other logins can reach.
pub fn strict_auth_requested() -> bool {
    std::env::var("MAINFRAME_STRICT_AUTH").as_deref() == Ok("1")
}

/// `MAINFRAME_DEV_ORIGINS`: the addresses of the pages a development or test run serves
/// the interface from. Empty in the installed app.
pub fn development_origins() -> String {
    std::env::var("MAINFRAME_DEV_ORIGINS").unwrap_or_default()
}

/// 32 random bytes as 64 lowercase hex chars.
fn generate_auth_secret() -> String {
    let bytes: [u8; 32] = rand::random();
    hex::encode(bytes)
}

/// Returns the existing secret, or mints a new 32-byte hex secret, persists it
/// via `save_config`, and returns it.
pub fn ensure_auth_secret() -> Result<String, ConfigError> {
    restrict_config_dir(&get_data_dir()?);
    if let Some(existing) = get_auth_secret()? {
        return Ok(existing);
    }
    let secret = generate_auth_secret();
    save_config(PartialMainframeConfig {
        auth_secret: Some(secret.clone()),
        ..PartialMainframeConfig::default()
    })?;
    Ok(secret)
}

/// Earlier releases created `~/.mainframe` and `config.json` readable by other
/// local users. A directory chosen with `$MAINFRAME_DATA_DIR`, or reached
/// through a symlink, may be shared on purpose, so only its `config.json` is
/// restricted.
fn restrict_config_dir(dir: &Path) {
    let symlinked = dir.symlink_metadata().is_ok_and(|meta| meta.is_symlink());
    let owned = (dir == default_data_dir(process_env) && !symlinked).then(|| dir.to_path_buf());
    for path in owned.into_iter().chain([dir.join(CONFIG_FILE)]) {
        if let Err(error) = crate::fs::restrict_to_owner(&path) {
            tracing::warn!(%error, path = %path.display(), "permissions not restricted");
        }
    }
}

#[cfg(test)]
#[path = "config_disable_tests.rs"]
mod disable_tests;
#[cfg(test)]
#[path = "config_tests.rs"]
mod tests;
