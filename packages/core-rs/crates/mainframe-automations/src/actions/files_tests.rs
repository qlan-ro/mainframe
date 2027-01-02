//! Files.append / files.write / files.read over real files, and `~` expansion.

use std::io::Read;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::{Value, json};

use crate::ports::FileGuard;
use crate::tokens::TokenValue;

use super::files::{FilesAppendAction, FilesReadAction, FilesWriteAction};
use super::http_tests::ctx;
use super::{Action, ActionCtx, expand_user_path};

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

    let mut previous = std::fs::File::open(&path).unwrap();
    let written = run(&FilesWriteAction, json!({"path": path, "content": "short"})).await;
    assert_eq!(written, Ok(json!({})));
    assert_eq!(
        std::fs::read_to_string(&path).unwrap(),
        "short",
        "write overwrites"
    );
    let mut kept = String::new();
    previous.read_to_string(&mut kept).unwrap();
    assert_eq!(kept, "one\n two \n\n", "the old text was never cut short");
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

struct Keeps(PathBuf);

impl FileGuard for Keeps {
    fn refuses(&self, path: &Path) -> bool {
        path.starts_with(&self.0)
    }
}

#[tokio::test]
async fn no_action_reaches_a_guarded_folder_through_a_link_or_another_spelling() {
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path().canonicalize().unwrap();
    let own = home.join("own");
    std::fs::create_dir(&own).unwrap();
    std::fs::write(own.join("config.json"), "kept").unwrap();
    symlink(&own, home.join("folder")).unwrap();
    symlink(own.join("config.json"), home.join("file")).unwrap();
    symlink(own.join("new.json"), home.join("unborn")).unwrap();
    let guarded = ActionCtx {
        files: Arc::new(Keeps(own.clone())),
        ..ctx(home.to_str().unwrap())
    };
    for path in [
        "own/config.json",
        "own/a/b/new.json",
        "folder/config.json",
        "folder/new.json",
        "file",
        "unborn",
        "gone/../own/config.json",
        "gone/../file",
        "gone/../unborn",
        "gone/../folder/config.json",
        "gone/../folder/new.json",
    ] {
        for to in [home.join(path), PathBuf::from(path)] {
            for (action, params) in [
                (&FilesReadAction as &dyn Action, json!({"path": to})),
                (&FilesWriteAction, json!({"path": to, "content": "x"})),
                (&FilesAppendAction, json!({"path": to, "content": "x"})),
            ] {
                let error = action.execute(&params, &guarded).await.unwrap_err().0;
                assert!(error.contains("Mainframe's own folders"), "{path}: {error}");
            }
        }
    }
    let left: Vec<_> = std::fs::read_dir(&own).unwrap().collect();
    assert_eq!(left.len(), 1, "nothing was created");
    assert_eq!(
        std::fs::read_to_string(own.join("config.json")).unwrap(),
        "kept"
    );
    assert!(!home.join("gone").exists());
}

#[test]
fn only_a_leading_tilde_expands_and_relative_paths_start_at_the_project() {
    let home = dirs::home_dir().unwrap();
    for (path, expanded) in [
        ("~", home.clone()),
        ("~/notes/log.md", home.join("notes/log.md")),
        ("/data/~backup", PathBuf::from("/data/~backup")),
    ] {
        for project in [None, Some("/project")] {
            let found = expand_user_path(path, project);
            assert_eq!(found.as_ref(), Some(&expanded), "{path}");
        }
    }
    let relative = |project| expand_user_path("rel/file.txt", project);
    assert_eq!(
        relative(Some("/project")),
        Some("/project/rel/file.txt".into())
    );
    assert_eq!(relative(None), None);
}
