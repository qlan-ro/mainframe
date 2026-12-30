//! A session whose app-server rejects `initialize` must not stay installed:
//! the server may still be alive reading stdin.
#![cfg(unix)]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::path::Path;
use std::sync::Arc;

use mainframe_adapter_api::AdapterSession;
use mainframe_adapter_codex::CodexSession;
use mainframe_background_tasks::tracker::BackgroundTaskTracker;
use mainframe_runtime::ResolvedPath;
use mainframe_types::adapter::{SessionOptions, SessionSpawnOptions};

/// Rejects `initialize`, then keeps reading stdin as a live server would.
const REJECTING_APP_SERVER: &str = r#"#!/bin/sh
IFS= read -r _initialize
printf '{"id":1,"error":{"code":-32600,"message":"unsupported client"}}\n'
cat >/dev/null
"#;

/// Spawns a session of the `codex` in `dir` and returns why that failed.
async fn refused_spawn(dir: &Path) -> String {
    let session = CodexSession::new(
        SessionOptions {
            codex_home: None,
            project_path: dir.to_string_lossy().into_owned(),
            chat_id: None,
            mainframe_chat_id: "chat-1".to_string(),
            session_file_path: None,
            fork_source: None,
        },
        None,
        ResolvedPath::from_value("/usr/bin:/bin"),
        Arc::new(BackgroundTaskTracker::new()),
    );
    let options = SessionSpawnOptions {
        model: None,
        permission_mode: None,
        plan_mode: None,
        executable_path: Some(dir.join("codex").to_string_lossy().into_owned()),
        system_prompt: None,
        tuning: None,
        small_fast_model: None,
        default_model: None,
        no_persistence: None,
        orchestration_mcp: None,
        read_only: false,
    };
    let error = session.spawn(Some(options), None).await.unwrap_err();
    assert!(!session.is_spawned());
    error.to_string()
}

#[tokio::test]
async fn a_rejected_handshake_leaves_the_session_unspawned() {
    let dir = tempfile::tempdir().unwrap();
    let fake = dir.path().join("codex");
    mainframe_runtime::test_support::write_shell_script(&fake, REJECTING_APP_SERVER).unwrap();
    refused_spawn(dir.path()).await;
}

#[tokio::test]
async fn a_missing_codex_is_named_instead_of_the_os_error() {
    let dir = tempfile::tempdir().unwrap();
    let error = refused_spawn(dir.path()).await;
    assert!(error.starts_with("Codex isn’t installed"), "{error}");
}
