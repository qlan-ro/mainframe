//! What only a listed page needs of a rollout: its first prompt and its last model.

use mainframe_types::sync::LockExt as _;
use std::collections::HashMap;
use std::io::SeekFrom;
use std::path::Path;
use std::sync::{Mutex, OnceLock};

use serde_json::Value;
use tokio::io::{AsyncReadExt, AsyncSeekExt};

use crate::external_session_parse::{first_user_prompt, parse_lines};
use crate::external_sessions::{Candidate, read_head};

/// Reaches the first real user prompt, which sits past Codex's bundled
/// preamble (~70KB in).
const PROMPT_BYTES: u64 = 192 * 1024;
const TAIL_BYTES: u64 = 64 * 1024;

#[derive(Debug, Clone, Default)]
pub(crate) struct Details {
    pub(crate) first_prompt: Option<String>,
    pub(crate) model: Option<String>,
}

struct CacheEntry {
    mtime_bits: u64,
    size: u64,
    details: Details,
}

static CACHE: OnceLock<Mutex<HashMap<String, CacheEntry>>> = OnceLock::new();

fn cache() -> &'static Mutex<HashMap<String, CacheEntry>> {
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub(crate) fn clear() {
    cache().lock_recover().clear();
}

pub(crate) async fn load(candidate: &Candidate) -> Details {
    let mtime_bits = candidate.mtime_ms.to_bits();
    if let Some(hit) = cache().lock_recover().get(&candidate.session_id)
        && hit.mtime_bits == mtime_bits
        && hit.size == candidate.size
    {
        return hit.details.clone();
    }
    let details = read(candidate).await.unwrap_or_else(|err| {
        tracing::warn!(
            error = %err,
            file_path = %candidate.file_path.display(),
            "failed to read rollout prompt"
        );
        Details::default()
    });
    cache().lock_recover().insert(
        candidate.session_id.clone(),
        CacheEntry {
            mtime_bits,
            size: candidate.size,
            details: details.clone(),
        },
    );
    details
}

async fn read(candidate: &Candidate) -> std::io::Result<Details> {
    let head = read_head(&candidate.file_path, PROMPT_BYTES).await?;
    let tail = read_tail(&candidate.file_path, candidate.size).await?;
    Ok(Details {
        first_prompt: first_user_prompt(&parse_lines(&head)),
        model: last_model(&tail).or_else(|| last_model(&head)),
    })
}

/// The model of the last turn that `chunk` holds whole.
fn last_model(chunk: &str) -> Option<String> {
    let turns = chunk
        .lines()
        .rev()
        .filter(|l| l.contains("\"turn_context\""));
    turns
        .filter_map(|line| serde_json::from_str::<Value>(line).ok())
        .filter(|line| line["type"] == "turn_context")
        .find_map(|line| Some(line["payload"]["model"].as_str()?.to_owned()))
}

/// Nothing for a compressed rollout, whose end can only be reached through all of it.
async fn read_tail(path: &Path, size: u64) -> std::io::Result<String> {
    if path.extension().is_some_and(|ext| ext == "zst") {
        return Ok(String::new());
    }
    let mut file = tokio::fs::File::open(path).await?;
    file.seek(SeekFrom::Start(size.saturating_sub(TAIL_BYTES)))
        .await?;
    let mut tail = Vec::new();
    file.take(TAIL_BYTES).read_to_end(&mut tail).await?;
    Ok(String::from_utf8_lossy(&tail).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    async fn a_listed_session_has_the_model_of_its_last_turn() {
        let turn = |model: &str| json!({"type": "turn_context", "payload": {"model": model}});
        let long = json!({"type": "event_msg", "payload": {"text": "x".repeat(200_000)}});
        let head = [turn("gpt-5.4"), turn("gpt-5.4")];
        for (case, end, expected) in [
            ("switched past the head", Some(turn("gpt-5.5")), "gpt-5.5"),
            ("no turn near the end", None, "gpt-5.4"),
        ] {
            let lines = head.iter().chain([&long]).chain(&end);
            let text: Vec<String> = lines.map(ToString::to_string).collect();
            let file = tempfile::NamedTempFile::new().unwrap();
            std::fs::write(file.path(), text.join("\n")).unwrap();
            let candidate = Candidate {
                session_id: case.into(),
                file_path: file.path().to_path_buf(),
                mtime_ms: 1.0,
                size: std::fs::metadata(file.path()).unwrap().len(),
            };
            let details = load(&candidate).await;
            assert_eq!(details.model.as_deref(), Some(expected), "{case}");
        }
    }
}
