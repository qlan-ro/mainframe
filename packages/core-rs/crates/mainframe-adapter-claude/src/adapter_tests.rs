use super::*;
use mainframe_types::paths::SessionFolders;
use std::path::{Path, PathBuf};

/// Reruns `test` in a process with its own `CLAUDE_CONFIG_DIR`. Only that run gets the folder.
fn claude_folder(test: &str) -> Option<PathBuf> {
    const FOLDER: &str = "MAINFRAME_TEST_CLAUDE_FOLDER";
    if let Some(folder) = std::env::var_os(FOLDER) {
        return Some(folder.into());
    }
    let folder = tempfile::tempdir().unwrap();
    let status = std::process::Command::new(std::env::current_exe().unwrap())
        .arg(test)
        .env("CLAUDE_CONFIG_DIR", folder.path())
        .env(FOLDER, folder.path())
        .status()
        .unwrap();
    assert!(status.success());
    None
}

fn transcript_in(claude: &Path, cwd: &str, session: &str) -> PathBuf {
    let project = claude
        .join("projects")
        .join(encode_claude_project_path(cwd));
    project.join(format!("{session}.jsonl"))
}

fn write_transcript(claude: &Path, cwd: &str, session: &str) -> PathBuf {
    let path = transcript_in(claude, cwd, session);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    let line = serde_json::json!({"type": "user", "cwd": cwd, "sessionId": session});
    std::fs::write(&path, format!("{line}\n")).unwrap();
    path
}

async fn importable(adapter: &ClaudeAdapter, folders: impl Into<SessionFolders>) -> Vec<String> {
    let sessions = adapter.external_sessions().unwrap();
    let page = sessions.list(folders.into(), Vec::new(), 0, 10).await;
    page.sessions.into_iter().map(|s| s.session_id).collect()
}

const SESSION: &str = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";

#[tokio::test]
async fn a_custom_claude_folder_holds_the_transcripts() {
    let Some(claude) = claude_folder("a_custom_claude_folder_holds_the_transcripts") else {
        return;
    };
    let adapter = ClaudeAdapter::default();
    let stored = write_transcript(&claude, "/work/app", SESSION);

    let found = adapter
        .locate_transcript(SESSION.into(), "/work/app".into(), None, None)
        .await
        .unwrap();
    let stored = stored.to_string_lossy().into_owned();
    assert_eq!(found, Some(TranscriptLocation::Present(stored)));
    assert_eq!(importable(&adapter, "/work/app").await, [SESSION]);

    let moved = adapter
        .relocate_transcript(SESSION.into(), "/work/app".into(), "/work/wt".into())
        .await
        .unwrap();
    let target = transcript_in(&claude, "/work/wt", SESSION);
    assert!(target.exists());
    assert_eq!(moved, target.to_str().map(str::to_string));
}

#[tokio::test]
async fn a_session_belongs_to_the_projects_whose_folders_it_ran_in() {
    let Some(claude) = claude_folder("a_session_belongs_to_the_projects_whose_folders_it_ran_in")
    else {
        return;
    };
    let adapter = ClaudeAdapter::default();
    write_transcript(&claude, "/work/app-fix", SESSION);
    let with_worktree = SessionFolders {
        project: "/work/app".into(),
        worktrees: vec!["/work/app-fix".into()],
    };
    assert_eq!(importable(&adapter, with_worktree).await, [SESSION]);
    assert_eq!(importable(&adapter, "/work/app-fix").await, [SESSION]);
    assert!(importable(&adapter, "/work/app").await.is_empty());
}

#[cfg(unix)]
#[tokio::test]
async fn a_project_behind_a_link_keeps_the_sessions_of_its_real_folder() {
    let Some(claude) =
        claude_folder("a_project_behind_a_link_keeps_the_sessions_of_its_real_folder")
    else {
        return;
    };
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    std::fs::create_dir_all(root.join("app/.worktrees/fix")).unwrap();
    std::os::unix::fs::symlink(root.join("app"), root.join("link")).unwrap();
    let path = |name: &str| root.join(name).to_str().unwrap().to_string();
    let adapter = ClaudeAdapter::default();
    write_transcript(&claude, &path("app"), SESSION);

    assert_eq!(importable(&adapter, path("link").as_str()).await, [SESSION]);

    let (project, worktree) = (path("link"), path("link/.worktrees/fix"));
    let moved = adapter
        .relocate_transcript(SESSION.into(), project, worktree)
        .await
        .unwrap();
    let target = transcript_in(&claude, &path("app/.worktrees/fix"), SESSION);
    assert!(target.exists());
    assert_eq!(moved, target.to_str().map(str::to_string));
}

#[test]
fn initial_transcript_path_is_the_project_jsonl_of_a_sanitized_session_id() {
    let projects = dirs::home_dir().unwrap().join(".claude/projects/-proj");
    for (id, file) in [
        ("session-id", "session-id.jsonl"),
        ("../../etc/passwd", "------etc-passwd.jsonl"),
    ] {
        let path = ClaudeAdapter::default().initial_transcript_path(id, "/proj");
        assert_eq!(path, projects.join(file).to_str().map(str::to_string));
    }
}

#[test]
fn get_tool_categories_matches_the_catalog() {
    let categories = ClaudeAdapter::default().get_tool_categories().unwrap();
    for (group, tool) in [
        (&categories.explore, "Read"),
        (&categories.hidden, "TodoWrite"),
        (&categories.hidden, "AskUserQuestion"),
        (&categories.progress, "TaskCreate"),
        (&categories.subagent, "Task"),
        (&categories.subagent, "Agent"),
    ] {
        assert!(group.contains(tool), "{tool}");
    }
}

#[test]
fn the_adapter_keeps_its_sessions_and_handles_plan_mode() {
    let adapter = ClaudeAdapter::default();
    let session = adapter.create_session(SessionOptions {
        codex_home: None,
        project_path: "/tmp".to_string(),
        chat_id: Some("chat-1".to_string()),
        mainframe_chat_id: "mf".to_string(),
        session_file_path: None,
        fork_source: None,
    });
    let sessions = adapter.sessions.lock().unwrap();
    assert_eq!(sessions.keys().collect::<Vec<_>>(), [session.id()]);
    assert!(adapter.create_plan_mode_handler().is_some());
}

/// A search reads through a session it opened before the project was removed.
#[tokio::test]
async fn a_read_that_outlasts_the_removal_of_its_project_saves_no_list() {
    let Some(claude) =
        claude_folder("a_read_that_outlasts_the_removal_of_its_project_saves_no_list")
    else {
        return;
    };
    let cache = tempfile::tempdir().unwrap();
    let adapter = ClaudeAdapter::default().with_history_cache_dir(cache.path().into());
    write_transcript(&claude, "/removed", SESSION);
    let open = || {
        adapter.create_session(SessionOptions {
            project_path: "/removed".into(),
            chat_id: Some(SESSION.into()),
            ..Default::default()
        })
    };
    let saved = || std::fs::read_dir(cache.path()).unwrap().count();

    let searching = open();
    adapter
        .forget_sessions(vec!["/removed".into()], Vec::new())
        .await;
    searching.load_history_background().await.unwrap();
    assert_eq!(saved(), 0);

    // The project was added again.
    open().load_history_background().await.unwrap();
    assert_eq!(saved(), 1);
}

#[tokio::test]
async fn forgetting_sessions_deletes_the_saved_lists_of_their_folders() {
    let Some(claude) =
        claude_folder("forgetting_sessions_deletes_the_saved_lists_of_their_folders")
    else {
        return;
    };
    let cache = tempfile::tempdir().unwrap();
    let adapter = ClaudeAdapter::default().with_history_cache_dir(cache.path().into());
    let index = adapter.history_index.clone().unwrap();
    let saved = || std::fs::read_dir(cache.path()).unwrap().count();
    let mut transcripts = Vec::new();
    for cwd in ["/ran-here", "/moved-here", "/another-project"] {
        let transcript = write_transcript(&claude, cwd, "session");
        index
            .related_files(transcript.parent().unwrap(), "session")
            .await;
        transcripts.push(transcript.to_string_lossy().into_owned());
    }
    assert_eq!(saved(), 3);
    let moved = vec![transcripts[1].clone()];
    adapter
        .forget_sessions(vec!["/ran-here".into()], moved)
        .await;
    assert_eq!(saved(), 1);
    index
        .forget(Path::new(&transcripts[2]).parent().unwrap())
        .await;
    assert_eq!(saved(), 0);
}
