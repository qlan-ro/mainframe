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

/// `~/.codex/sessions`.
fn default_sessions_root() -> Option<PathBuf> {
    dirs::home_dir().map(|h| h.join(".codex").join("sessions"))
}

pub(crate) async fn locate_codex_transcript(
    thread_id: &str,
    deps: Option<&CodexTranscriptDeps<'_>>,
) -> Option<TranscriptLocation> {
    let ids = [thread_id.to_string()];
    let metadata = match deps.and_then(|d| d.lookup) {
        Some(lookup) => lookup(&ids),
        None => lookup_agent_metadata(&ids),
    };
    let indexed = metadata
        .get(thread_id)?
        .rollout_path
        .as_deref()
        .filter(|p| !p.is_empty())?;
    let root = deps
        .and_then(|d| d.sessions_root.clone())
        .or_else(default_sessions_root)?;
    if !matches!(tokio::fs::metadata(indexed).await, Err(error) if error.kind() == std::io::ErrorKind::NotFound)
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
    match find_rollout(root, thread_id.to_owned()).await {
        Ok(Some(path)) => Some(present(&path)),
        Ok(None) => Some(TranscriptLocation::Missing),
        Err(_) => None,
    }
}

fn present(path: &Path) -> TranscriptLocation {
    TranscriptLocation::Present(path.to_string_lossy().into_owned())
}

async fn find_rollout(root: PathBuf, thread_id: String) -> std::io::Result<Option<PathBuf>> {
    tokio::task::spawn_blocking(move || {
        let archived = root.with_file_name("archived_sessions");
        let mut dirs = vec![archived, root];
        let suffix = format!("-{thread_id}.jsonl");
        while let Some(dir) = dirs.pop() {
            let entries = match std::fs::read_dir(dir) {
                Ok(entries) => entries,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                Err(error) => return Err(error),
            };
            for entry in entries {
                let entry = entry?;
                let kind = entry.file_type()?;
                if kind.is_dir() {
                    dirs.push(entry.path());
                } else if kind.is_file() {
                    let name = entry.file_name();
                    let name = name.to_string_lossy();
                    let plain = name.strip_suffix(".zst").unwrap_or(&name);
                    if plain.starts_with("rollout-") && plain.ends_with(&suffix) {
                        return entry.path().canonicalize().map(Some);
                    }
                }
            }
        }
        Ok(None)
    })
    .await?
}

#[cfg(test)]
#[path = "transcript_tests.rs"]
mod tests;
