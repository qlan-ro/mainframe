use std::fs;
use std::io;
use std::path::{Path, PathBuf};

const SHARED_ENTRIES: &[&str] = &[
    "auth.json",
    "config.toml",
    "mcp-oauth-locks",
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

pub(crate) fn owner_home() -> Option<PathBuf> {
    let path = std::env::var_os("CODEX_HOME")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or_else(|| dirs::home_dir().map(|home| home.join(".codex")))?;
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

pub fn provision_home(data_dir: &Path) -> io::Result<bool> {
    let owner =
        owner_home().ok_or_else(|| io::Error::other("Cannot locate the owner Codex home"))?;
    provision(&owner, data_dir).map(|home| home.is_some())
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

    for name in SHARED_ENTRIES {
        link_entry(&owner.join(name), &home.join(name))?;
    }
    link_auth_locks(&owner, &home)?;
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

fn link_auth_locks(owner: &Path, home: &Path) -> io::Result<()> {
    let entries = match fs::read_dir(owner) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error),
    };
    for entry in entries {
        let entry = entry?;
        let name = entry.file_name();
        if name
            .to_str()
            .is_some_and(|s| s.starts_with("auth") && s.ends_with(".lock"))
        {
            link_entry(&entry.path(), &home.join(name))?;
        }
    }
    Ok(())
}

fn link_entry(source: &Path, dest: &Path) -> io::Result<()> {
    match fs::metadata(source) {
        Ok(_) => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error),
    }
    match std::os::unix::fs::symlink(source, dest) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
            if fs::read_link(dest).is_ok_and(|target| target == source) {
                Ok(())
            } else {
                Err(io::Error::other(
                    "Shared Codex home entry conflicts with an existing file",
                ))
            }
        }
        Err(error) => Err(error),
    }
}

#[cfg(test)]
#[path = "home_tests.rs"]
mod tests;
