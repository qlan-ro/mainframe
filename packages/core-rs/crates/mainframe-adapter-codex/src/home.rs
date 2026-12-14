use std::fs;
use std::io;
use std::path::{Path, PathBuf};

const AUTH: &str = "auth.json";
const SHARED_ENTRIES: &[&str] = &[
    "config.toml",
    "mcp-oauth-locks",
    "AGENTS.override.md",
    "AGENTS.md",
    "agents",
    "skills",
    "rules",
    "prompts",
    "plugins",
    "policy",
    "mcp",
    "installation_id",
];

pub fn owner_home() -> Option<PathBuf> {
    owner_home_from(std::env::var_os("CODEX_HOME"), dirs::home_dir())
}

pub(crate) fn owner_home_from(
    codex_home: Option<std::ffi::OsString>,
    user_home: Option<PathBuf>,
) -> Option<PathBuf> {
    let path = codex_home
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or_else(|| user_home.map(|home| home.join(".codex")))?;
    std::path::absolute(path).ok()
}

pub(crate) fn apply_home(command: &mut tokio::process::Command, home: Option<&Path>) {
    if let Some(home) = home {
        let sqlite_home = serde_json::Value::String(home.to_string_lossy().into_owned());
        command
            .env("CODEX_HOME", home)
            .env("CODEX_SQLITE_HOME", home)
            .args(["-c", &format!("sqlite_home={sqlite_home}")]);
    }
}

pub fn provision_home(owner: &Path, data_dir: &Path) -> io::Result<bool> {
    provision(owner, data_dir).map(|home| home.is_some())
}

fn provision(owner: &Path, data_dir: &Path) -> io::Result<Option<PathBuf>> {
    let owner = match owner.canonicalize() {
        Ok(canonical) => canonical,
        Err(error) if error.kind() == io::ErrorKind::NotFound => std::path::absolute(owner)?,
        Err(error) => return Err(error),
    };
    if !file_credentials(&owner)? {
        return Ok(None);
    }
    let home = data_dir.canonicalize()?.join("codex-home");
    if home.starts_with(&owner) || owner.starts_with(&home) {
        return Err(io::Error::other(
            "Mainframe and owner Codex homes must be separate",
        ));
    }
    mainframe_runtime::fs::create_private_dir_all(&home)?;
    if !fs::symlink_metadata(&home)?.is_dir() {
        return Err(io::Error::other("Mainframe Codex home must be a directory"));
    }

    if matches!(
        reconcile(&owner.join(AUTH), &home.join(AUTH))?,
        Entry::Local | Entry::Kept
    ) {
        return Err(io::Error::other(
            "Mainframe's Codex home has its own auth.json; remove it to use your Codex sign-in",
        ));
    }
    let locks = auth_locks(&owner, &home)?;
    for name in SHARED_ENTRIES
        .iter()
        .copied()
        .chain(locks.iter().map(String::as_str))
    {
        let dest = home.join(name);
        if reconcile(&owner.join(name), &dest)? == Entry::Kept {
            tracing::warn!(path = %dest.display(), "Keeping a local Codex home entry instead of the owner's");
        }
    }
    Ok(Some(home))
}

fn file_credentials(owner: &Path) -> io::Result<bool> {
    let text = match fs::read_to_string(owner.join("config.toml")) {
        Ok(text) => text,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(true),
        Err(error) => return Err(error),
    };
    let config = text.parse::<toml::Table>().map_err(|_| {
        io::Error::new(io::ErrorKind::InvalidData, "Cannot parse Codex config.toml")
    })?;
    let profile = config
        .get("profile")
        .and_then(toml::Value::as_str)
        .and_then(|name| config.get("profiles")?.get(name));
    let mode = profile
        .and_then(|value| value.get("cli_auth_credentials_store"))
        .or_else(|| config.get("cli_auth_credentials_store"));
    Ok(mode.is_none_or(|value| value.as_str() == Some("file")))
}

fn auth_locks(owner: &Path, home: &Path) -> io::Result<Vec<String>> {
    let mut names = std::collections::BTreeSet::new();
    for dir in [owner, home] {
        let entries = match fs::read_dir(dir) {
            Ok(entries) => entries,
            Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
            Err(error) => return Err(error),
        };
        for entry in entries {
            let name = entry?.file_name().into_string().unwrap_or_default();
            if name.starts_with("auth") && name.ends_with(".lock") {
                names.insert(name);
            }
        }
    }
    Ok(names.into_iter().collect())
}

#[derive(Debug, Eq, PartialEq)]
enum Entry {
    Linked,
    Absent,
    /// A real file the owner home doesn't have.
    Local,
    /// A real file kept in place of the owner's entry.
    Kept,
}

/// Makes `dest` a link to `source`, or absent when `source` is; a real file stays.
fn reconcile(source: &Path, dest: &Path) -> io::Result<Entry> {
    let shared = match fs::metadata(source) {
        Ok(_) => true,
        Err(error) if error.kind() == io::ErrorKind::NotFound => false,
        Err(error) => return Err(error),
    };
    match fs::symlink_metadata(dest) {
        Ok(meta) if meta.file_type().is_symlink() => {
            if shared && fs::read_link(dest)? == source {
                return Ok(Entry::Linked);
            }
            remove_link(dest)?;
        }
        Ok(_) if shared => return Ok(Entry::Kept),
        Ok(_) => return Ok(Entry::Local),
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }
    if !shared {
        return Ok(Entry::Absent);
    }
    match std::os::unix::fs::symlink(source, dest) {
        Ok(()) => Ok(Entry::Linked),
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
            if fs::read_link(dest).is_ok_and(|target| target == source) {
                Ok(Entry::Linked)
            } else {
                Err(error)
            }
        }
        Err(error) => Err(error),
    }
}

fn remove_link(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

#[cfg(test)]
#[path = "home_tests.rs"]
mod tests;
