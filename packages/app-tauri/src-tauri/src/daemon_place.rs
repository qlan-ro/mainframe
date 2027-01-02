//! Where this Mac's daemon keeps its files and which auth secret it uses, by
//! the daemon's own rule (`mainframe_config`).
//!
//! A daemon reads its config once, when it starts. What it was started with
//! therefore holds until the next start, whatever happens to `config.json`.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use mainframe_config::CONFIG_FILE;
use zeroize::Zeroizing;

/// Files that hold secrets: the auth secret, which lets its holder register a
/// signing key, credential values on a computer without a keychain, and what
/// the shell profile exports.
const SECRET_FILES: [&str; 3] = [
    CONFIG_FILE,
    "automation-credentials.json",
    crate::shell_env::cache::CACHE_FILE_NAME,
];

pub struct DaemonPlace {
    /// Where `config.json` is, whatever `dataDir` it names.
    pub config_dir: PathBuf,
    /// Where everything the daemon stores is.
    pub data_dir: PathBuf,
    /// Empty until the daemon's first start has made one.
    secret: OnceLock<Zeroizing<String>>,
}

impl DaemonPlace {
    /// The place of a daemon that starts now with the environment `env`.
    pub fn resolve(env: impl Fn(&str) -> Option<String>) -> Self {
        let config_dir = mainframe_config::config_dir(&env);
        let config = mainframe_config::load(&config_dir, &env);
        let secret = OnceLock::new();
        if let Some(found) = mainframe_config::auth_secret(&config, &env) {
            secret.get_or_init(|| Zeroizing::new(found));
        }
        Self {
            config_dir,
            data_dir: PathBuf::from(config.data_dir),
            secret,
        }
    }

    /// For a daemon this app didn't start: its environment is taken to be ours.
    pub fn of_this_process() -> Self {
        Self::resolve(mainframe_config::process_env)
    }

    pub fn auth_secret(&self) -> Option<&str> {
        if self.secret.get().is_none() {
            let config = mainframe_config::load(&self.config_dir, |_| None);
            let made = mainframe_config::auth_secret(&config, |_| None)?;
            self.secret.get_or_init(|| Zeroizing::new(made));
        }
        self.secret.get().map(|secret| secret.as_str())
    }

    /// Whether `path` is one of [`SECRET_FILES`] under any spelling or link.
    pub fn is_secret(&self, path: &Path) -> bool {
        [&self.config_dir, &self.data_dir].iter().any(|dir| {
            SECRET_FILES
                .iter()
                .any(|name| is_same_file(path, &dir.join(name)))
        })
    }
}

#[cfg(unix)]
fn is_same_file(one: &Path, other: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    let file = |path: &Path| std::fs::metadata(path).map(|meta| (meta.dev(), meta.ino()));
    matches!((file(one), file(other)), (Ok(one), Ok(other)) if one == other)
}

#[cfg(not(unix))]
fn is_same_file(one: &Path, other: &Path) -> bool {
    matches!(
        (std::fs::canonicalize(one), std::fs::canonicalize(other)),
        (Ok(one), Ok(other)) if one == other
    )
}

#[cfg(test)]
#[path = "daemon_place_tests.rs"]
pub mod tests;
