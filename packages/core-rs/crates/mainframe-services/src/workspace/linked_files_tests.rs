use std::process::Command;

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
    write("node_modules/x/index.js", "x");
    write("target/release/app", "x");
    let path = dir.path().to_str().unwrap().to_string();
    (dir, path)
}

async fn named(path: &str, text: String) -> Vec<String> {
    let files = linked_files(path, &[text]).await.unwrap();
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
    for text in [
        "../secret and qa/ and gone.md",
        "Put the key in .env, or `app/.env.local`.",
        "node_modules/x/index.js",
        "It is at target/release/app",
    ] {
        assert!(named(&path, text.into()).await.is_empty(), "{text}");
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
async fn keeps_each_file_at_its_own_path_and_refuses_what_it_cannot_read() {
    let (_dir, path) = worktree();
    let kept = tempfile::tempdir().unwrap();
    let files = linked_files(&path, &["qa/report.html".into()])
        .await
        .unwrap();
    keep_files(&path, &files, kept.path()).await.unwrap();
    let copy = std::fs::read_to_string(kept.path().join("qa/shots/1.png")).unwrap();
    assert_eq!(copy, "one");
    let gone = LinkedFile {
        path: "qa/gone.png".into(),
        size: 3,
    };
    assert!(keep_files(&path, &[gone], kept.path()).await.is_err());
}
