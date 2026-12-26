//! The folders of Claude's newest sessions: one history folder per working
//! folder, and the newest transcript in it names that folder.

use std::path::{Path, PathBuf};
use std::time::SystemTime;

use mainframe_adapter_api::MAX_RECENT_FOLDERS;
use mainframe_types::recent_folder::RecentFolder;
use mainframe_types::time::to_iso8601;
use tokio::io::{AsyncBufReadExt as _, AsyncReadExt as _, BufReader};

use crate::external_session_paths::is_uuid_jsonl;

/// The working folder is on one of the first lines.
const HEAD_BYTES: u64 = 64 * 1024;

pub(crate) async fn recent_folders(projects_root: &Path) -> Vec<RecentFolder> {
    let mut histories = entries(projects_root, |_| true).await;
    histories.truncate(MAX_RECENT_FOLDERS);
    let mut found = Vec::new();
    for (_, history) in histories {
        let transcripts = entries(&history, is_uuid_jsonl).await;
        let Some((modified, newest)) = transcripts.into_iter().next() else {
            continue;
        };
        if let Some(path) = working_folder(&newest).await {
            let last_used_at = to_iso8601(modified.into());
            found.push(RecentFolder { path, last_used_at });
        }
    }
    found
}

/// What `folder` has under a `wanted` name, newest first.
async fn entries(folder: &Path, wanted: impl Fn(&str) -> bool) -> Vec<(SystemTime, PathBuf)> {
    let mut found = Vec::new();
    let Ok(mut read) = tokio::fs::read_dir(folder).await else {
        return found;
    };
    while let Ok(Some(entry)) = read.next_entry().await {
        if !wanted(&entry.file_name().to_string_lossy()) {
            continue;
        }
        if let Ok(modified) = entry.metadata().await.and_then(|meta| meta.modified()) {
            found.push((modified, entry.path()));
        }
    }
    found.sort_by(|a, b| b.cmp(a));
    found
}

async fn working_folder(transcript: &Path) -> Option<String> {
    let file = tokio::fs::File::open(transcript).await.ok()?;
    let mut lines = BufReader::new(file.take(HEAD_BYTES)).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        let entry = serde_json::from_str::<serde_json::Value>(&line);
        if let Some(cwd) = entry.ok().as_ref().and_then(|entry| entry["cwd"].as_str()) {
            return Some(cwd.to_owned());
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::*;

    #[tokio::test]
    async fn each_history_folder_names_the_folder_of_its_newest_session() {
        let root = tempfile::tempdir().unwrap();
        let session = |folder: &str, id: u8, text: &str, minutes: u64| {
            let folder = root.path().join(folder);
            std::fs::create_dir_all(&folder).unwrap();
            let name = format!("019de09f-93b4-7832-b2aa-c6b3dae200{id:02}.jsonl");
            std::fs::write(folder.join(&name), text).unwrap();
            let file = std::fs::File::options().write(true).open(folder.join(name));
            let at = SystemTime::UNIX_EPOCH + Duration::from_secs(minutes * 60);
            file.unwrap().set_modified(at).unwrap();
        };
        let line = |cwd: &str| format!("{{\"type\":\"summary\"}}\n{{\"cwd\":\"{cwd}\"}}\n");
        session("-work-shop", 1, &line("/work/old-name"), 1);
        session("-work-shop", 2, &line("/work/shop"), 3);
        session("-work-broken", 3, "not json\n", 4);
        std::fs::write(root.path().join("-work-shop/notes.jsonl"), line("/no")).unwrap();
        for tree in 0..60 {
            let cwd = format!("/work/trees/{tree}");
            session(&cwd.replace('/', "-"), 4, &line(&cwd), 5);
        }

        let found = recent_folders(root.path()).await;
        let shop = RecentFolder {
            path: "/work/shop".into(),
            last_used_at: "1970-01-01T00:03:00.000Z".into(),
        };
        assert_eq!(found.len(), 61);
        assert_eq!(found.last(), Some(&shop), "behind its many worktrees");
        assert!(recent_folders(&root.path().join("none")).await.is_empty());
    }
}
