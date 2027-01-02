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
    /// Every folder that may hold secrets, those of earlier starts included.
    secret_dirs: Vec<PathBuf>,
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
        let data_dir = PathBuf::from(config.data_dir);
        let mut secret_dirs = vec![config_dir.clone(), data_dir.clone()];
        // A link can lead elsewhere by the next start, and the folder keeps its secrets.
        secret_dirs.extend(
            [&config_dir, &data_dir]
                .into_iter()
                .flat_map(std::fs::canonicalize),
        );
        Self {
            secret_dirs,
            config_dir,
            data_dir,
            secret,
        }
    }

    /// The place of a daemon started again: what `earlier` left stays secret.
    pub fn following(mut self, earlier: &Self) -> Self {
        for dir in &earlier.secret_dirs {
            if !self.secret_dirs.contains(dir) {
                self.secret_dirs.push(dir.clone());
            }
        }
        self
    }

    /// For a daemon this app didn't start: its environment is taken to be ours.
    pub fn of_this_process() -> Self {
        Self::resolve(mainframe_config::process_env)
    }

    /// The first call after the daemon made its secret settles it.
    pub fn auth_secret(&self) -> Option<&str> {
        if self.secret.get().is_none() {
            let config = mainframe_config::load(&self.config_dir, |_| None);
            let made = mainframe_config::auth_secret(&config, |_| None)?;
            self.secret.get_or_init(|| Zeroizing::new(made));
        }
        self.secret.get().map(|secret| secret.as_str())
    }

    /// Whether `path` is one of [`SECRET_FILES`], or a copy the daemon put
    /// aside, under any spelling or link.
    pub fn is_secret(&self, path: &Path) -> bool {
        self.secret_dirs.iter().any(|dir| {
            let named = SECRET_FILES.iter().map(|name| dir.join(name));
            named
                .chain(config_copies(dir))
                .any(|secret| is_same_file(path, &secret))
        })
    }
}

/// A broken `config.json` is kept as `config.json.invalid.<time>`.
fn config_copies(dir: &Path) -> impl Iterator<Item = PathBuf> {
    let prefix = format!("{CONFIG_FILE}.");
    std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(move |entry| entry.file_name().to_string_lossy().starts_with(&prefix))
        .map(|entry| entry.path())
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

// Elsewhere the home folder can't be replaced, and tests would read the real one.
#[cfg(all(test, unix))]
#[path = "daemon_place_tests.rs"]
pub mod tests;
