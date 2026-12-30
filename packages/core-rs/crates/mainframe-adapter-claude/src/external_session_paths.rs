//! Path helpers for discovering Claude's own external session JSONL files under
//! `<Claude folder>/projects/<encoded>/`.

use mainframe_types::paths::{SessionFolders, encode_claude_project_path};

/// basename (minus `.jsonl`) is a UUID — skips progress.jsonl, queue-operation.jsonl, etc.
pub(crate) fn is_uuid_jsonl(filename: &str) -> bool {
    let Some(stem) = filename.strip_suffix(".jsonl") else {
        return false;
    };
    mainframe_types::paths::is_uuid(stem)
}

/// Resolve symlinks before encoding, falling back to the input if realpath fails.
pub(crate) async fn canonicalize_project_path(p: &str) -> String {
    // Unicode NFC normalization is absent, so paths with combining marks may
    // encode differently from the CLI. ASCII paths are unaffected.
    let nfc = p.to_string();
    match tokio::fs::canonicalize(&nfc).await {
        Ok(rp) => rp.to_string_lossy().to_string(),
        Err(_) => nfc, // project path may not exist on disk (still encode it)
    }
}

/// Discover every encoded dir under the projects root whose prefix matches one of the folders.
pub(crate) async fn discover_project_dirs(folders: &SessionFolders) -> Vec<String> {
    let root = crate::transcript::claude_projects_root();
    let prefixes: Vec<String> = folders.all().map(encode_claude_project_path).collect();
    let mut entries = match tokio::fs::read_dir(&root).await {
        Ok(e) => e,
        Err(_) => return Vec::new(), // no Claude session dir for this project
    };
    let mut out: Vec<String> = Vec::new();
    while let Ok(Some(entry)) = entries.next_entry().await {
        let name = entry.file_name().to_string_lossy().to_string();
        let own = |prefix: &String| {
            let rest = name.strip_prefix(prefix.as_str());
            rest.is_some_and(|rest| rest.is_empty() || rest.starts_with('-'))
        };
        if prefixes.iter().any(own) {
            out.push(root.join(&name).to_string_lossy().to_string());
        }
    }
    out
}
