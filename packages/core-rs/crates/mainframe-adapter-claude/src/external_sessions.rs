//! Lists importable external (Claude-native) sessions for a project: a stat-only
//! candidate scan across matching `~/.claude/projects` dirs, then bounded-
//! concurrency enrichment with a process-lifetime cache.

use mainframe_types::sync::LockExt as _;
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering as AtomicOrdering};
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;

use mainframe_types::adapter::{ExternalSession, ExternalSessionPage};
use mainframe_types::paths::SessionFolders;

use crate::external_session_cache::{ExternalSessionCache, get_cached, set_cached};
use crate::external_session_enrich::{Candidate, enrich_session};
use crate::external_session_paths::{
    canonicalize_project_path, discover_project_dirs, is_uuid_jsonl,
};

const DEFAULT_LIMIT: i64 = 50;
const ENRICH_CONCURRENCY: usize = 8;
const TITLE_GEN_PREFIX: &str = "Generate a short title (2-5 words) for a coding chat that";

#[derive(Debug, Clone, Copy, Default)]
pub struct ExternalSessionListOpts {
    pub offset: Option<i64>,
    pub limit: Option<i64>,
}

/// Stat-only candidate pass over the real folders: UUID-named jsonl across
/// matching dirs, deduped + sorted mtime desc.
pub(crate) async fn scan_lite_candidates(
    folders: &SessionFolders,
    exclude_set: &HashSet<String>,
) -> Vec<Candidate> {
    let dirs = discover_project_dirs(folders).await;
    let mut by_session: HashMap<String, Candidate> = HashMap::new();

    for dir in dirs {
        let mut entries = match tokio::fs::read_dir(&dir).await {
            Ok(e) => e,
            Err(_) => continue, // dir vanished between discovery and read
        };
        while let Ok(Some(entry)) = entries.next_entry().await {
            let name = entry.file_name().to_string_lossy().to_string();
            let Some(session_id) = candidate_session_id(&name, exclude_set) else {
                continue;
            };
            let file_path = Path::new(&dir).join(&name).to_string_lossy().to_string();
            let meta = match tokio::fs::metadata(&file_path).await {
                Ok(m) => m,
                Err(_) => continue, // file deleted mid-scan
            };
            let mtime_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs_f64() * 1000.0)
                .unwrap_or(0.0);
            let size = meta.len();
            let better = match by_session.get(&session_id) {
                None => true,
                Some(prev) => mtime_ms > prev.mtime_ms,
            };
            if better {
                by_session.insert(
                    session_id.clone(),
                    Candidate {
                        session_id,
                        file_path,
                        mtime_ms,
                        size,
                    },
                );
            }
        }
    }

    let mut candidates: Vec<Candidate> = by_session.into_values().collect();
    // `b.mtimeMs - a.mtimeMs || (a.sessionId < b.sessionId ? 1 : -1)`
    sort_candidates(&mut candidates);
    candidates
}

/// Enrich a window with bounded concurrency, using the cache for unchanged files.
async fn enrich_window(
    window: Vec<Candidate>,
    folders: &SessionFolders,
    cache: &ExternalSessionCache,
) -> Vec<ExternalSession> {
    let len = window.len();
    let n = std::cmp::min(ENRICH_CONCURRENCY, len);
    let window = Arc::new(window);
    let out: Arc<Mutex<Vec<Option<ExternalSession>>>> = Arc::new(Mutex::new(vec![None; len]));
    let next = Arc::new(AtomicUsize::new(0));

    let mut handles = Vec::with_capacity(n);
    for _ in 0..n {
        let window = window.clone();
        let out = out.clone();
        let next = next.clone();
        let cache = cache.clone();
        let folders = folders.clone();
        handles.push(tokio::spawn(async move {
            loop {
                let i = next.fetch_add(1, AtomicOrdering::SeqCst);
                if i >= window.len() {
                    return;
                }
                let c = &window[i];
                if let Some(cached) = get_cached(&cache, &c.session_id, c.mtime_ms, c.size) {
                    // It can be read already for another project, whose folder's name starts with this one's.
                    let project_path = folders.project.clone();
                    let own = folders.hold(cached.cwd.as_deref());
                    out.lock_recover()[i] = own.then_some(ExternalSession {
                        project_path,
                        ..cached
                    });
                    continue;
                }
                if let Some(meta) = enrich_session(c, &folders).await {
                    set_cached(&cache, &c.session_id, c.mtime_ms, c.size, meta.clone());
                    out.lock_recover()[i] = Some(meta);
                }
            }
        }));
    }
    for h in handles {
        if let Err(error) = h.await {
            tracing::warn!(%error, path = %folders.project, operation = "enrich_session", "session enrichment worker failed");
        }
    }

    let results = out.lock_recover().clone();
    results
        .into_iter()
        .flatten()
        .filter(|s| !is_title_gen_ghost(s))
        .collect()
}

/// Belt-and-suspenders for pre-existing title-gen ghost files.
fn is_title_gen_ghost(s: &ExternalSession) -> bool {
    match &s.first_prompt {
        Some(fp) => !fp.is_empty() && fp.starts_with(TITLE_GEN_PREFIX),
        None => false,
    }
}

pub async fn list_external_sessions(
    mut folders: SessionFolders,
    exclude_session_ids: &[String],
    opts: Option<ExternalSessionListOpts>,
    cache: &ExternalSessionCache,
) -> ExternalSessionPage {
    let offset = std::cmp::max(0, opts.and_then(|o| o.offset).unwrap_or(0));
    let limit = opts.and_then(|o| o.limit).unwrap_or(DEFAULT_LIMIT);

    // scan_lite_candidates is infallible here (all fallible steps are handled
    // internally), so there is no lite-scan error branch to handle.
    let exclude_set: HashSet<String> = exclude_session_ids.iter().cloned().collect();
    folders.project = canonicalize_project_path(&folders.project).await;
    let candidates = scan_lite_candidates(&folders, &exclude_set).await;

    let total = i64::try_from(candidates.len()).unwrap_or(i64::MAX);
    if limit <= 0 {
        return ExternalSessionPage {
            sessions: Vec::new(),
            total,
            next_offset: None,
        };
    }

    let start = usize::try_from(offset)
        .unwrap_or(usize::MAX)
        .min(candidates.len());
    let limit = usize::try_from(limit).unwrap_or(usize::MAX);
    let end = start.saturating_add(limit).min(candidates.len());
    let window: Vec<Candidate> = candidates[start..end].to_vec();
    let sessions = enrich_window(window, &folders, cache).await;
    let next_offset = (end < candidates.len())
        .then(|| i64::try_from(end).ok())
        .flatten();
    ExternalSessionPage {
        sessions,
        total,
        next_offset,
    }
}

fn sort_candidates(candidates: &mut [Candidate]) {
    candidates.sort_by(|a, b| {
        if b.mtime_ms != a.mtime_ms {
            b.mtime_ms
                .partial_cmp(&a.mtime_ms)
                .unwrap_or(Ordering::Equal)
        } else if a.session_id < b.session_id {
            Ordering::Greater
        } else {
            Ordering::Less
        }
    });
}

fn candidate_session_id(name: &str, exclude_set: &HashSet<String>) -> Option<String> {
    if !is_uuid_jsonl(name) {
        return None;
    }
    let session_id = name[..name.len() - ".jsonl".len()].to_string();
    if exclude_set.contains(&session_id) {
        return None;
    }
    Some(session_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::external_session_cache::new_external_session_cache;

    #[tokio::test]
    async fn nonexistent_project_yields_empty_page() {
        let cache = new_external_session_cache();
        let page = list_external_sessions(
            "/tmp/mainframe-does-not-exist-xyzzy-42".into(),
            &[],
            None,
            &cache,
        )
        .await;
        assert_eq!(page.total, 0);
        assert!(page.sessions.is_empty());
        assert_eq!(page.next_offset, None);
    }

    #[test]
    fn a_candidate_is_a_uuid_transcript_the_caller_did_not_exclude() {
        let id = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
        let known = "9b2d7c11-4f89-41d3-9a0c-0305e82c3301";
        for (name, expected) in [
            (format!("{id}.jsonl"), Some(id.to_string())),
            (format!("{known}.jsonl"), None),
            (format!("{id}.json"), None),
            ("progress.jsonl".to_string(), None),
            ("queue-operation.jsonl".to_string(), None),
        ] {
            let excluded = HashSet::from([known.to_string()]);
            assert_eq!(candidate_session_id(&name, &excluded), expected, "{name}");
        }
    }
}
