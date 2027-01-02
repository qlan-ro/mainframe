//! One line of a session's `.env.local`, written without showing what else is
//! in the file. The value reaches the file and nothing else: no error has it.

use std::io::Write as _;
use std::path::{Path, PathBuf};

use super::git_exclude::{Kept, keep_out_of_git};

pub const ENV_FILE: &str = ".env.local";
const MAX_FILE: u64 = 1024 * 1024;
const MAX_VALUE: usize = 16 * 1024;

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum EnvFileError {
    #[error("Enter the key on one line, without quotes around it.")]
    InvalidValue,
    #[error(
        "Git keeps .env.local in this project, so the key would be committed. Nothing was saved."
    )]
    Tracked,
    #[error(
        "Git doesn’t ignore .env.local here, so the key could be committed. Nothing was saved."
    )]
    NotIgnored,
    #[error(".env.local isn’t an ordinary file in the session’s folder, so nothing was saved.")]
    NotAFile,
    #[error("Mainframe couldn’t write .env.local in the session’s folder.")]
    Unwritable,
}

/// A name a shell and every dotenv reader take.
#[must_use]
pub fn is_env_name(name: &str) -> bool {
    let first = |c: char| c.is_ascii_alphabetic() || c == '_';
    name.len() <= 128
        && name.starts_with(first)
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// A line for a `.env.local` that Git ignores.
pub struct ReadyLine {
    path: PathBuf,
    name: String,
    line: zeroize::Zeroizing<String>,
}

/// Has Git ignore `<folder>/.env.local`, so that [`ReadyLine::write`] can set
/// `name` in it.
pub async fn prepare(folder: &str, name: &str, value: &str) -> Result<ReadyLine, EnvFileError> {
    let line = env_line(name, value).ok_or(EnvFileError::InvalidValue)?;
    let path = Path::new(folder).join(ENV_FILE);
    ordinary(&path)?;
    match keep_out_of_git(folder, ENV_FILE).await {
        Ok(Kept::Out | Kept::NoRepository) => {}
        Ok(Kept::Tracked) => return Err(EnvFileError::Tracked),
        Err(error) => {
            tracing::warn!(%error, "could not have git ignore the env file");
            return Err(EnvFileError::NotIgnored);
        }
    }
    Ok(ReadyLine {
        path,
        name: name.to_owned(),
        line: line.into(),
    })
}

impl ReadyLine {
    pub async fn write(self) -> Result<(), EnvFileError> {
        let write = move || {
            write_line(&self.path, &self.name, &self.line).map_err(|error| {
                tracing::warn!(kind = ?error.kind(), "could not write the env file");
                EnvFileError::Unwritable
            })
        };
        tokio::task::spawn_blocking(write)
            .await
            .map_err(|_| EnvFileError::Unwritable)?
    }
}

/// Refuses a link, which could lead out of the folder.
fn ordinary(path: &Path) -> Result<(), EnvFileError> {
    match std::fs::symlink_metadata(path) {
        Ok(found) if found.is_file() && found.len() <= MAX_FILE => Ok(()),
        Ok(_) => Err(EnvFileError::NotAFile),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err(EnvFileError::Unwritable),
    }
}

/// `NAME=value`, quoted when a reader would cut or expand it bare.
fn env_line(name: &str, value: &str) -> Option<String> {
    let value = value.trim();
    if value.is_empty() || value.len() > MAX_VALUE || value.chars().any(char::is_control) {
        return None;
    }
    let bare = |c: char| c.is_ascii_alphanumeric() || "_-./+=:@%,~".contains(c);
    if value.chars().all(bare) {
        Some(format!("{name}={value}\n"))
    } else if !value.contains('\'') {
        Some(format!("{name}='{value}'\n"))
    } else if !value.contains(['"', '$', '`', '\\']) {
        Some(format!("{name}=\"{value}\"\n"))
    } else {
        None
    }
}

/// Whether `line` sets `name`, and ends there: a quoted value can run on.
fn sets(line: &[u8], name: &str) -> bool {
    let line = String::from_utf8_lossy(line);
    let line = line.trim_start();
    let line = line.strip_prefix("export ").unwrap_or(line).trim_start();
    let Some(value) = line
        .strip_prefix(name)
        .and_then(|rest| rest.trim_start().strip_prefix('='))
    else {
        return false;
    };
    let value = value.trim();
    let quote = value.chars().next().filter(|c| "'\"`".contains(*c));
    quote.is_none_or(|quote| value[1..].contains(quote))
}

/// The other lines stay byte for byte. The last line of a name counts, so an
/// older one that could not be replaced is overruled by the new one at the end.
fn with_line(existing: &[u8], name: &str, line: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(existing.len() + line.len() + 1);
    let mut placed = false;
    for old in existing.split_inclusive(|byte| *byte == b'\n') {
        if !sets(old, name) {
            out.extend_from_slice(old);
        } else if !std::mem::replace(&mut placed, true) {
            out.extend_from_slice(line.as_bytes());
        }
    }
    let run_on = existing
        .split(|byte| *byte == b'\n')
        .any(|old| !sets(old, name) && sets(&[old, b"'\"`"].concat(), name));
    if placed && !run_on {
        return out;
    }
    if out.last().is_some_and(|byte| *byte != b'\n') {
        out.push(b'\n');
    }
    out.extend_from_slice(line.as_bytes());
    out
}

/// The new file takes the old one's place whole, so a link put there meanwhile
/// is replaced, not followed. Only the owner can read it.
fn write_line(path: &PathBuf, name: &str, line: &str) -> std::io::Result<()> {
    let existing = zeroize::Zeroizing::new(match read_no_link(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(error) => return Err(error),
    });
    let folder = path.parent().ok_or(std::io::ErrorKind::NotFound)?;
    // `tempfile` makes it readable by the owner only.
    let mut file = tempfile::Builder::new()
        .prefix(".env.local.")
        .tempfile_in(folder)?;
    let content = zeroize::Zeroizing::new(with_line(&existing, name, line));
    file.write_all(&content)?;
    file.as_file().sync_all()?;
    file.persist(path).map_err(|error| error.error)?;
    Ok(())
}

fn read_no_link(path: &Path) -> std::io::Result<Vec<u8>> {
    use std::io::Read as _;
    let mut options = std::fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use rustix::fs::OFlags;
        use std::os::unix::fs::OpenOptionsExt as _;
        let flags = OFlags::NOFOLLOW | OFlags::NONBLOCK;
        options.custom_flags(flags.bits() as i32);
    }
    let file = options.open(path)?;
    let mut content = Vec::new();
    file.take(MAX_FILE + 1).read_to_end(&mut content)?;
    if content.len() as u64 > MAX_FILE {
        return Err(std::io::ErrorKind::FileTooLarge.into());
    }
    Ok(content)
}

#[cfg(test)]
#[path = "env_file_tests.rs"]
mod tests;
