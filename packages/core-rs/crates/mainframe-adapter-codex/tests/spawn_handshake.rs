//! A session whose app-server rejects `initialize` must not stay installed:
//! the server may still be alive reading stdin.
#![cfg(unix)]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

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

#[tokio::test]
async fn a_rejected_handshake_leaves_the_session_unspawned() {
    let dir = tempfile::tempdir().unwrap();
    let fake = dir.path().join("codex");
    mainframe_runtime::test_support::write_shell_script(&fake, REJECTING_APP_SERVER).unwrap();
    let session = CodexSession::new(
        SessionOptions {
            codex_home: None,
            project_path: dir.path().to_string_lossy().into_owned(),
            chat_id: None,
            mainframe_chat_id: "chat-1".to_string(),
            session_file_path: None,
            fork_source: None,
        },
        None,
        ResolvedPath::from_value("/usr/bin:/bin"),
        Arc::new(BackgroundTaskTracker::new()),
    );

    let spawned = session
        .spawn(
            Some(SessionSpawnOptions {
                model: None,
                permission_mode: None,
                plan_mode: None,
                executable_path: Some(fake.to_string_lossy().into_owned()),
                system_prompt: None,
                tuning: None,
                small_fast_model: None,
                default_model: None,
                no_persistence: None,
                orchestration_mcp: None,
            }),
            None,
        )
        .await;

    assert!(spawned.is_err());
    assert!(!session.is_spawned());
}
