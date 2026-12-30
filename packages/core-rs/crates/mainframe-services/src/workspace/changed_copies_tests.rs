use std::process::Command;

use super::super::linked_files::LinkedFile;
use super::*;

fn git(cwd: &Path, args: &[&str]) {
    let done = Command::new("git").args(args).current_dir(cwd).status();
    assert!(done.unwrap().success(), "git {args:?}");
}

fn write(root: &Path, file: &str, text: &str) {
    let path = root.join(file);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, text).unwrap();
}

#[tokio::test]
async fn names_every_ignored_file_that_would_be_lost_also_beside_a_project_in_a_subfolder() {
    let dir = tempfile::tempdir().unwrap();
    let (repo, tree) = (dir.path().join("repo"), dir.path().join("tree"));
    write(
        &repo,
        ".gitignore",
        ".env\n*.db\ndata/\nnode_modules\nqa/\npruned/\n",
    );
    write(&repo, "app/a.txt", "a");
    git(&repo, &["init", "-q"]);
    git(&repo, &["add", "."]);
    let who = ["-c", "user.name=t", "-c", "user.email=t@t"];
    let commit = ["-c", "commit.gpgsign=false", "commit", "-qm", "init"];
    git(&repo, &[&who[..], &commit].concat());
    git(&repo, &["worktree", "add", "-q", tree.to_str().unwrap()]);

    for (file, in_project, in_worktree) in [
        ("app/same.db", Some("rows"), "rows"),
        ("app/other.db", Some("rows"), "ROWS"),
        ("app/longer.db", Some("rows"), "rows and rows"),
        (".env", None, "KEY=2"),
        ("qa/report.html", None, "kept with the session"),
        ("app/.cache/x.db", None, "made again"),
    ] {
        in_project.inspect(|text| write(&repo, file, text));
        write(&tree, file, in_worktree);
    }
    for n in 0..30 {
        write(&repo, &format!("data/{n}"), "rows");
        write(&tree, &format!("data/{n}"), "rows");
    }
    std::os::unix::fs::symlink(&repo, tree.join("node_modules")).unwrap();

    let app = repo.join("app");
    let (app, worktree) = (app.to_str().unwrap(), tree.to_str().unwrap());
    let kept = LinkedFiles {
        kept: vec![LinkedFile {
            path: "qa/report.html".into(),
            size: 1,
        }],
        // The project has the same one.
        lost: vec!["app/same.db".into()],
    };
    let lost = [".env", "app/longer.db", "app/other.db"];
    assert_eq!(changed_copies(app, worktree, &kept).await.unwrap(), lost);

    // Found to be the same above, so only a changed file is read again.
    let locked = |mode| {
        let mode = std::os::unix::fs::PermissionsExt::from_mode(mode);
        std::fs::set_permissions(tree.join("data/3"), mode).unwrap();
    };
    locked(0o000);
    let again = changed_copies(app, worktree, &kept).await;
    locked(0o644);
    assert_eq!(again.unwrap(), lost);

    write(&tree, "data/new", "rows");
    let found = changed_copies(app, worktree, &kept).await.unwrap();
    assert_eq!(found[lost.len()..], ["data/"]);
    std::fs::remove_file(tree.join("data/new")).unwrap();

    // As a database does, which grows by whole pages.
    write(&tree, "data/7", "ROWS");
    let found = changed_copies(app, worktree, &kept).await.unwrap();
    assert_eq!(found[lost.len()..], ["data/"]);
    write(&tree, "data/7", "rows");

    // Left of a worktree that Git pruned. Git doesn't stop at it, so it goes too.
    write(&tree, "pruned/old/.git", "gitdir: /gone/worktrees/old");
    write(&tree, "pruned/notes.db", "rows");
    let found = changed_copies(app, worktree, &kept).await.unwrap();
    assert_eq!(found[lost.len()..], ["pruned/"]);
}
