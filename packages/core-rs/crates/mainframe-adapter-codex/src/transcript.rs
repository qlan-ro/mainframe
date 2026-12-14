use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::rollout_reader::{RolloutReaderDeps, resolve_rollout_path};

use mainframe_types::transcript::TranscriptLocation;

use crate::thread_registry::{AgentMetadata, lookup_agent_metadata};

/// Registry lookup — injectable for tests; defaults to Codex's state DB.
/// `Send + Sync` so the `Adapter::locate_transcript` override yields a `Send`
/// future (the trait boxes futures as `Send`).
pub type LookupFn<'a> = dyn Fn(&[String]) -> HashMap<String, AgentMetadata> + Send + Sync + 'a;

#[derive(Default)]
pub struct CodexTranscriptDeps<'a> {
    /// Registry lookup — injectable for tests; defaults to `lookup_agent_metadata`.
    pub lookup: Option<&'a LookupFn<'a>>,
    /// Sessions root the rollout must live under — injectable for tests.
    pub sessions_root: Option<PathBuf>,
}

fn default_sessions_root() -> Option<PathBuf> {
    crate::home::owner_home().map(|home| home.join("sessions"))
}

pub(crate) async fn locate_codex_transcript(
    thread_id: &str,
    deps: Option<&CodexTranscriptDeps<'_>>,
) -> Option<TranscriptLocation> {
    mainframe_adapter_api::transcript_lookup::locate(thread_id, lookup_transcript(thread_id, deps))
        .await
}

async fn lookup_transcript(
    thread_id: &str,
    deps: Option<&CodexTranscriptDeps<'_>>,
) -> Option<TranscriptLocation> {
    let ids = [thread_id.to_string()];
    let metadata = match deps.and_then(|d| d.lookup) {
        Some(lookup) => lookup(&ids),
        None => lookup_agent_metadata(&ids),
    };
    let indexed = metadata
        .get(thread_id)
        .and_then(|row| row.rollout_path.as_deref())
        .filter(|p| !p.is_empty());
    let root = deps
        .and_then(|d| d.sessions_root.clone())
        .or_else(default_sessions_root)?;
    if let Some(indexed) = indexed
        && !matches!(tokio::fs::metadata(indexed).await, Err(error) if error.kind() == std::io::ErrorKind::NotFound)
    {
        let deps = RolloutReaderDeps {
            sessions_root: Some(root),
        };
        let path = resolve_rollout_path(indexed, None, Some(&deps)).await?;
        return tokio::fs::metadata(&path)
            .await
            .ok()?
            .is_file()
            .then(|| present(&path));
    }
    match find_rollout(root, thread_id.to_owned(), indexed.map(PathBuf::from)).await {
        Ok(Some(path)) => Some(present(&path)),
        Ok(None) => Some(TranscriptLocation::Missing),
        Err(_) => None,
    }
}

fn present(path: &Path) -> TranscriptLocation {
    TranscriptLocation::Present(path.to_string_lossy().into_owned())
}

fn preferred_days(root: &Path, thread_id: &str, indexed: Option<&Path>) -> Vec<PathBuf> {
    let mut days = Vec::new();
    let indexed_day = indexed
        .and_then(Path::parent)
        .and_then(|path| path.strip_prefix(root).ok())
        .and_then(Path::to_str)
        .and_then(|path| chrono::NaiveDate::parse_from_str(path, "%Y/%m/%d").ok());
    let uuid_day =
        (thread_id.is_ascii() && thread_id.len() == 36 && thread_id.as_bytes()[14] == b'7')
            .then(|| format!("{}{}", &thread_id[..8], &thread_id[9..13]))
            .and_then(|hex| i64::from_str_radix(&hex, 16).ok())
            .and_then(chrono::DateTime::from_timestamp_millis)
            .map(|date| date.date_naive());
    for day in [indexed_day, uuid_day].into_iter().flatten() {
        for offset in [0, -1, 1] {
            let path = root.join(
                (day + chrono::Duration::days(offset))
                    .format("%Y/%m/%d")
                    .to_string(),
            );
            if !days.contains(&path) {
                days.push(path);
            }
        }
    }
    days
}

async fn find_rollout(
    root: PathBuf,
    thread_id: String,
    indexed: Option<PathBuf>,
) -> std::io::Result<Option<PathBuf>> {
    tokio::task::spawn_blocking(move || {
        let preferred = preferred_days(&root, &thread_id, indexed.as_deref());
        let archived = root.with_file_name("archived_sessions");
        let allowed: Vec<_> = [&root, &archived]
            .into_iter()
            .filter_map(|path| path.canonicalize().ok())
            .collect();
        let mut dirs = vec![(root, true), (archived, true)];
        dirs.extend(preferred.into_iter().rev().map(|day| (day, false)));
        scan_rollouts(dirs, &allowed, &format!("-{thread_id}.jsonl"))
    })
    .await?
}

fn scan_rollouts(
    mut dirs: Vec<(PathBuf, bool)>,
    allowed: &[PathBuf],
    suffix: &str,
) -> std::io::Result<Option<PathBuf>> {
    let mut remaining = 20_000;
    while let Some((dir, recursive)) = dirs.pop() {
        let entries = match std::fs::read_dir(dir) {
            Ok(entries) => entries,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(error) => return Err(error),
        };
        for entry in entries {
            if remaining == 0 {
                return Err(std::io::Error::other("rollout lookup limit reached"));
            }
            remaining -= 1;
            let entry = entry?;
            let kind = entry.file_type()?;
            if kind.is_dir() && recursive {
                dirs.push((entry.path(), true));
            } else if kind.is_file() {
                let name = entry.file_name();
                let name = name.to_string_lossy();
                let plain = name.strip_suffix(".zst").unwrap_or(&name);
                if plain.starts_with("rollout-") && plain.ends_with(suffix) {
                    let resolved = entry.path().canonicalize()?;
                    if allowed.iter().any(|root| resolved.starts_with(root)) {
                        return Ok(Some(resolved));
                    }
                }
            }
        }
    }
    Ok(None)
}

#[cfg(test)]
#[path = "transcript_tests.rs"]
mod tests;

pub(crate) async fn locate_in_home(
    thread_id: &str,
    home: Option<&Path>,
) -> Option<TranscriptLocation> {
    let Some(home) = home else {
        return locate_codex_transcript(thread_id, None).await;
    };
    let registry = crate::thread_registry::ThreadRegistryDeps {
        db_path: Some(home.join("state_5.sqlite")),
    };
    let lookup =
        |ids: &[String]| crate::thread_registry::lookup_agent_metadata_with(ids, Some(&registry));
    let deps = CodexTranscriptDeps {
        lookup: Some(&lookup),
        sessions_root: Some(home.join("sessions")),
    };
    locate_codex_transcript(thread_id, Some(&deps)).await
}
