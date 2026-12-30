//! Run_command through a real shell: chips stay data, output and failure shapes, where it runs,
//! and that cancelling the step kills the child.

use serde_json::{Value, json};

use crate::tokens::TokenValue;

use super::Action;
use super::http_tests::ctx;
use super::run_command::RunCommandAction;
use super::shell::{resolve_shell, spawn_script};

/// The outputs as JSON. A login shell may print its own banner first, so text is matched at the end.
async fn run(params: Value, project_root: &str, worktree: Option<&str>) -> Result<Value, String> {
    let mut ctx = ctx(project_root);
    ctx.worktree_path = worktree.map(str::to_string);
    let outputs = RunCommandAction.execute(&params, &ctx).await;
    outputs
        .map(|outputs| TokenValue::Record(outputs).to_json())
        .map_err(|error| error.0)
}

#[tokio::test]
async fn each_chip_reaches_the_script_as_its_own_verbatim_value() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_str().unwrap();
    let hostile =
        format!("; touch {root}/pwned; $(touch {root}/pwned2); `touch {root}/pwned3`; echo owned");
    let script = json!([
        {"literal": "printf 'BEGIN%sMID%sMID%sEND' "},
        {"chip": hostile},
        {"literal": " "},
        // zsh never word-splits, so losing the quotes shows there only with an empty chip.
        {"chip": ""},
        {"literal": " "},
        {"chip": "a b"},
    ]);

    let outputs = run(
        json!({"script": script, "runIn": "project root"}),
        root,
        None,
    )
    .await
    .unwrap();

    let expected = format!("BEGIN{hostile}MIDMIDa bEND");
    assert!(
        outputs["output"].as_str().unwrap().ends_with(&expected),
        "{outputs}"
    );
    assert_eq!(outputs["exitCode"], 0.0);
    let created = std::fs::read_dir(dir.path()).unwrap().count();
    assert_eq!(created, 0, "a chip escaped into shell source");
}

#[tokio::test]
async fn output_is_split_on_request_and_failures_explain_themselves() {
    let root = std::env::temp_dir();
    let root = root.to_str().unwrap();
    let script = |source: &str| json!({"script": [{"literal": source}], "runIn": "project root"});
    let mut lines = script(r"printf 'a\n b \n\nc\n'");
    lines["outputAs"] = json!("lines");
    let outputs = run(lines, root, None).await.unwrap();
    assert_eq!(outputs["output"], json!(["a", "b", "c"]));

    let mut unknown = script("true");
    unknown["nope"] = json!(1);
    for (params, start, reason) in [
        (
            script("echo boom >&2; exit 3"),
            "run_command exited 3: ",
            "boom",
        ),
        (
            script("exit 7"),
            "run_command exited 7: ",
            "(no stderr output)",
        ),
        // 9 MB, over the 8 MB cap.
        (
            script("dd if=/dev/zero bs=1048576 count=9 2>/dev/null | tr '\\0' x"),
            "run_command output exceeded ",
            "write large data to a file",
        ),
        (
            json!({"script": [], "runIn": "project root"}),
            "invalid input for 'run_command': ",
            "script must not be empty",
        ),
        (
            unknown,
            "invalid input for 'run_command': ",
            "unknown field `nope`",
        ),
    ] {
        let error = run(params, root, None).await.unwrap_err();
        assert!(
            error.starts_with(start) && error.contains(reason),
            "{reason}: {error}"
        );
    }
}

#[tokio::test]
async fn it_runs_in_the_project_the_worktree_or_a_folder_inside_the_project() {
    let dir = tempfile::tempdir().unwrap();
    let base = dir.path().canonicalize().unwrap();
    for folder in ["proj/sub", "escape", "wt"] {
        std::fs::create_dir_all(base.join(folder)).unwrap();
    }
    let path = |folder: &str| base.join(folder).to_str().unwrap().to_string();
    let worktree = path("wt");
    for (run_in, custom_path, worktree, expected) in [
        ("project root", None, None, Ok("proj")),
        ("custom", Some("sub"), None, Ok("proj/sub")),
        ("worktree", None, Some(worktree.as_str()), Ok("wt")),
        (
            "custom",
            Some("../escape"),
            None,
            Err("run_command custom cwd '../escape' is outside the project folder"),
        ),
        (
            "custom",
            None,
            None,
            Err("run_command runIn 'custom' requires customPath"),
        ),
        (
            "worktree",
            None,
            None,
            Err("run_command runIn \"worktree\" requested but no worktree is active for this run"),
        ),
    ] {
        let mut params = json!({"script": [{"literal": "pwd -P"}], "runIn": run_in});
        if let Some(custom_path) = custom_path {
            params["customPath"] = json!(custom_path);
        }
        match (run(params, &path("proj"), worktree).await, expected) {
            (Ok(outputs), Ok(folder)) => {
                let cwd = outputs["output"].as_str().unwrap();
                assert!(cwd.ends_with(&path(folder)), "{run_in}: ran in {cwd}");
            }
            (outcome, expected) => {
                let expected = expected.map(Value::from).map_err(str::to_string);
                assert_eq!(outcome, expected, "{run_in} {custom_path:?}");
            }
        }
    }
}

#[tokio::test]
async fn dropping_the_spawn_future_kills_the_shell_subprocess() {
    // Cancellation drops the walk future mid-`run_command`; kill_on_drop(true)
    // must take the shell (and its descendants) down with it. A fakes-only
    // conformance suite can't spawn a real process, so this guards it directly:
    // a killed child never reaches its sentinel-touch, an orphaned one does.
    let dir = tempfile::tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap().to_string();
    let sentinel = dir.path().join("touched-after-kill");
    let shell = resolve_shell().await;
    let script = format!("sleep 1; : > {}", sentinel.display());

    let handle = tokio::spawn(async move {
        let _ = spawn_script(&shell, &script, &cwd, &[]).await;
    });

    // Let the shell enter its sleep, then abort, which drops the future and its Child.
    tokio::time::sleep(std::time::Duration::from_millis(400)).await;
    handle.abort();

    // An orphan would touch the sentinel at ~1s.
    tokio::time::sleep(std::time::Duration::from_millis(1600)).await;
    assert!(
        !sentinel.exists(),
        "orphaned shell survived cancellation and touched the sentinel"
    );
}
