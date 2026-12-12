//! Files.append / files.write / files.read over real files, and `~` expansion.

use std::path::PathBuf;

use serde_json::{Value, json};

use crate::tokens::TokenValue;

use super::files::{FilesAppendAction, FilesReadAction, FilesWriteAction};
use super::http_tests::ctx;
use super::{Action, expand_user_path};

async fn run(action: &dyn Action, params: Value) -> Result<Value, String> {
    let outputs = action.execute(&params, &ctx("/tmp")).await;
    outputs
        .map(|outputs| TokenValue::Record(outputs).to_json())
        .map_err(|error| error.0)
}

#[tokio::test]
async fn a_file_is_appended_to_read_back_and_overwritten() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("log/health.md");
    for content in ["one\n", " two \n\n"] {
        let appended = run(
            &FilesAppendAction,
            json!({"path": path, "content": content}),
        )
        .await;
        assert_eq!(
            appended,
            Ok(json!({})),
            "append creates the folder and has no outputs"
        );
    }
    let text = run(&FilesReadAction, json!({"path": path})).await;
    assert_eq!(
        text,
        Ok(json!({"content": "one\n two \n\n"})),
        "a text read is raw"
    );
    let lines = run(&FilesReadAction, json!({"path": path, "outputAs": "lines"})).await;
    assert_eq!(
        lines,
        Ok(json!({"content": ["one", "two"]})),
        "lines are trimmed, blanks dropped"
    );

    let written = run(&FilesWriteAction, json!({"path": path, "content": "short"})).await;
    assert_eq!(written, Ok(json!({})));
    assert_eq!(
        std::fs::read_to_string(&path).unwrap(),
        "short",
        "write truncates"
    );
}

#[tokio::test]
async fn failures_name_the_action_and_the_cause() {
    let missing = run(&FilesReadAction, json!({"path": "/nonexistent/nope.txt"}))
        .await
        .unwrap_err();
    assert!(
        missing.starts_with("files.read failed for '/nonexistent/nope.txt': "),
        "{missing}"
    );
    let params = json!({"path": "/nonexistent/x", "content": "c", "mode": "0777"});
    let unknown = run(&FilesWriteAction, params).await.unwrap_err();
    assert!(
        unknown.starts_with("invalid input for 'files.write': unknown field `mode`"),
        "{unknown}"
    );
}

#[test]
fn only_a_leading_tilde_expands_and_relative_paths_start_at_the_cwd() {
    let home = dirs::home_dir().unwrap();
    for (path, expanded) in [
        ("~", home.clone()),
        ("~/notes/log.md", home.join("notes/log.md")),
        ("/data/~backup", PathBuf::from("/data/~backup")),
        (
            "rel/file.txt",
            std::env::current_dir().unwrap().join("rel/file.txt"),
        ),
    ] {
        assert_eq!(expand_user_path(path), expanded, "{path}");
    }
}
