//! The folders of Codex's newest sessions. Rollouts lie in one folder per day,
//! so only the newest days are read.

use std::path::{Path, PathBuf};

use mainframe_adapter_api::MAX_RECENT_FOLDERS;
use mainframe_types::recent_folder::RecentFolder;

use crate::external_sessions::{WALK_MAX_DEPTH, load_meta, ms_to_iso, walk_rollouts};

/// Several sessions in a row often share a folder.
const MAX_ROLLOUTS: usize = 2 * MAX_RECENT_FOLDERS;

pub(crate) async fn recent_folders(sessions_root: &Path) -> Vec<RecentFolder> {
    let mut rollouts = Vec::new();
    'days: for year in newest(sessions_root).await {
        for month in newest(&year).await {
            for day in newest(&month).await {
                walk_rollouts(day, WALK_MAX_DEPTH, &mut rollouts).await;
                if rollouts.len() >= MAX_ROLLOUTS {
                    break 'days;
                }
            }
        }
    }
    rollouts.sort_by(|a, b| b.mtime_ms.total_cmp(&a.mtime_ms));
    let mut found: Vec<RecentFolder> = Vec::new();
    for rollout in rollouts.iter().take(MAX_ROLLOUTS) {
        let cwd = load_meta(rollout).await.and_then(|meta| meta.cwd);
        let Some(path) = cwd.filter(|cwd| found.iter().all(|known| known.path != *cwd)) else {
            continue;
        };
        let last_used_at = ms_to_iso(rollout.mtime_ms);
        found.push(RecentFolder { path, last_used_at });
        if found.len() == MAX_RECENT_FOLDERS {
            break;
        }
    }
    found
}

/// The folders in `parent`, whose names are dates, last one first.
async fn newest(parent: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    if let Ok(mut read) = tokio::fs::read_dir(parent).await {
        while let Ok(Some(entry)) = read.next_entry().await {
            if entry.file_type().await.is_ok_and(|kind| kind.is_dir()) {
                found.push(entry.path());
            }
        }
    }
    found.sort_by(|a, b| b.cmp(a));
    found
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, SystemTime};

    use super::*;

    #[tokio::test]
    async fn the_newest_days_name_each_folder_once_at_its_last_use() {
        let root = tempfile::tempdir().unwrap();
        let rollout = |day: &str, id: u8, cwd: &str, minutes: u64| {
            let folder = root.path().join(day);
            std::fs::create_dir_all(&folder).unwrap();
            let name = format!("rollout-x-019de09f-93b4-7832-b2aa-c6b3dae200{id:02}.jsonl");
            let meta = serde_json::json!({ "type": "session_meta", "payload": { "cwd": cwd } });
            std::fs::write(folder.join(&name), format!("{meta}\n")).unwrap();
            let file = std::fs::File::options().write(true).open(folder.join(name));
            let at = SystemTime::UNIX_EPOCH + Duration::from_secs(minutes * 60);
            file.unwrap().set_modified(at).unwrap();
        };
        rollout("2026/02/01", 71, "/work/shop", 4);
        rollout("2026/01/31", 72, "/work/docs", 5);
        rollout("2025/12/31", 73, "/work/shop", 1);

        let found = recent_folders(root.path()).await;
        let expected = [("/work/docs", 5), ("/work/shop", 4)].map(|(path, minute)| RecentFolder {
            path: path.into(),
            last_used_at: format!("1970-01-01T00:0{minute}:00.000Z"),
        });
        assert_eq!(found, expected);
    }
}
