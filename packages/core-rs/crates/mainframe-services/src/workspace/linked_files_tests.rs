use std::process::Command;

use super::super::kept_files::{forget_files, keep_files, kept_copies};
use super::*;

fn worktree() -> (tempfile::TempDir, String) {
    let dir = tempfile::tempdir().unwrap();
    let git = |args: &[&str]| {
        let out = Command::new("git")
            .args(args)
            .current_dir(dir.path())
            .output();
        assert!(out.unwrap().status.success());
    };
    let write = |path: &str, text: &str| {
        let at = dir.path().join(path);
        std::fs::create_dir_all(at.parent().unwrap()).unwrap();
        std::fs::write(at, text).unwrap();
    };
    git(&["init", "-q"]);
    write(".gitignore", "qa/\n.env\nnode_modules/\ntarget/\n");
    write("src/a.ts", "tracked");
    git(&["add", "."]);
    write(
        "qa/report.html",
        "<img src=\"shots/1.png\"><a href='https://x.dev/qa'>",
    );
    write("qa/shots/1.png", "one");
    write("qa/my notes.md", "notes");
    write("qa/unnamed.png", "unnamed");
    write(".env", "KEY=1");
    write("app/.env.local", "KEY=1");
    for secret in [
        "credentials.json",
        ".npmrc",
        ".dev.vars",
        "key.pem",
        "keys/id_ed25519",
        "deploy/prod.env",
    ] {
        write(secret, "secret");
    }
    write("node_modules/x/index.js", "x");
    write("target/release/app", "x");
    write(
        "target/bench/index.html",
        "<link href='style.css'><img src='plot.svg'>",
    );
    write("target/bench/style.css", "p {}");
    write("target/bench/plot.svg", "<svg>");
    let path = dir.path().to_str().unwrap().to_string();
    (dir, path)
}

async fn linked(path: &str, text: &str) -> LinkedFiles {
    let paths = WorktreePaths::of(path, []).await.unwrap();
    linked_files(&paths, &[text.into()]).await.unwrap()
}

/// What stays with the chat.
async fn named(path: &str, text: String) -> Vec<String> {
    let files = linked(path, &text).await.kept;
    files.into_iter().map(|file| file.path).collect()
}

#[tokio::test]
async fn finds_the_linked_files_git_does_not_keep_and_what_a_page_shows() {
    let (_dir, path) = worktree();
    let text = format!(
        "See [report]({path}/qa/report.html#L3), [notes](<qa/my notes.md>) and src/a.ts:12."
    );
    assert_eq!(
        named(&path, text).await,
        ["qa/my notes.md", "qa/report.html", "qa/shots/1.png"]
    );
    let encoded = "file://".to_string() + &path + "/qa/my%20notes.md:4:1, `./qa/unnamed.png`!";
    assert_eq!(
        named(&path, encoded).await,
        ["qa/my notes.md", "qa/unnamed.png"]
    );
}

#[tokio::test]
async fn a_secret_or_a_built_program_gets_no_copy_and_is_named_as_lost() {
    let (_dir, path) = worktree();
    let secrets = "The keys are in credentials.json, .npmrc, .dev.vars, key.pem, keys/id_ed25519 and deploy/prod.env.";
    let build = "See target/bench/index.html, then run target/release/app.";
    for (text, kept, lost) in [
        ("../secret and qa/ and gone.md", &[][..], &[][..]),
        ("node_modules/x/index.js", &[], &[]),
        (
            "Put the key in .env, or `app/.env.local`.",
            &[],
            &[".env", "app/.env.local"],
        ),
        (
            secrets,
            &[],
            &[
                ".dev.vars",
                ".npmrc",
                "credentials.json",
                "deploy/prod.env",
                "key.pem",
                "keys/id_ed25519",
            ],
        ),
        (
            build,
            &[
                "target/bench/index.html",
                "target/bench/plot.svg",
                "target/bench/style.css",
            ],
            &["target/release/app"],
        ),
    ] {
        assert_eq!(named(&path, text.into()).await, kept, "{text}");
        assert_eq!(linked(&path, text).await.lost, lost, "{text}");
    }
}

#[cfg(unix)]
#[tokio::test]
async fn a_link_out_of_the_worktree_is_not_copied() {
    let (_dir, path) = worktree();
    let outside = tempfile::NamedTempFile::new().unwrap();
    std::os::unix::fs::symlink(outside.path(), format!("{path}/qa/out.txt")).unwrap();
    assert!(named(&path, "qa/out.txt".into()).await.is_empty());
}

#[tokio::test]
async fn copies_open_until_forgotten_and_a_file_that_cannot_be_read_fails() {
    let (_dir, path) = worktree();
    let data = tempfile::tempdir().unwrap();
    let kept = data.path().join("chat");
    let paths = WorktreePaths::of(&path, []).await.unwrap();
    let files = linked(&path, "qa/report.html").await.kept;
    keep_files(&paths, false, &files, &kept).await.unwrap();
    let picture = Path::new(&path).join("qa/shots/1.png");
    let copies = kept_copies(&kept, &picture).await;
    let copy = std::fs::read_to_string(kept.join(&copies[0])).unwrap();
    assert_eq!(copy, "one");
    // The chat works somewhere else, where the same words mean another file.
    let relative = kept_copies(&kept, Path::new("qa/shots/1.png")).await;
    assert!(relative.is_empty());
    let gone = LinkedFile {
        path: "qa/gone.png".into(),
        size: 3,
    };
    assert!(keep_files(&paths, true, &[gone], &kept).await.is_err());
    forget_files(&kept).await.unwrap();
    assert!(kept_copies(&kept, &picture).await.is_empty());
    assert_eq!(std::fs::read_dir(data.path()).unwrap().count(), 0);
}
