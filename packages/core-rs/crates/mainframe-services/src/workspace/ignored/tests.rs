use std::os::unix::fs::{PermissionsExt, symlink};
use std::process::Command;

use super::*;

/// A project that ignores its secrets, with a worktree beside it.
struct Project {
    dir: tempfile::TempDir,
}

impl Project {
    fn new(files: &[&str]) -> Self {
        let this = Self {
            dir: tempfile::tempdir().unwrap(),
        };
        std::fs::create_dir(this.root()).unwrap();
        this.write(
            ".gitignore",
            ".env*\ncerts/\nnode_modules/\n*.local.json\n*.pem\n",
        );
        this.git(&["init", "-q", "-b", "main"]);
        this.git(&["add", ".gitignore"]);
        let who = ["-c", "user.name=t", "-c", "user.email=t@t"];
        let commit = ["-c", "commit.gpgsign=false", "commit", "-qm", "init"];
        this.git(&[&who[..], &commit].concat());
        for file in files {
            this.write(file, file);
        }
        this
    }

    fn root(&self) -> PathBuf {
        self.dir.path().join("shop")
    }

    fn path(&self) -> String {
        self.root().to_string_lossy().into_owned()
    }

    fn worktree(&self) -> PathBuf {
        let path = self.dir.path().join("tree");
        self.git(&["worktree", "add", "-q", path.to_str().unwrap()]);
        path
    }

    fn write(&self, file: &str, text: &str) {
        let path = self.root().join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn git(&self, args: &[&str]) {
        let mut git = Command::new("git");
        let done = git.args(args).current_dir(self.root()).status().unwrap();
        assert!(done.success(), "git {args:?}");
    }

    async fn ticked(&self) -> Vec<String> {
        default_copies(&self.path()).await.unwrap()
    }
}

fn owned(files: &[&str]) -> Vec<String> {
    files.iter().map(|file| (*file).to_owned()).collect()
}

#[tokio::test]
async fn lists_what_git_ignores_without_packages_and_ticks_the_env_files() {
    let project = Project::new(&[
        ".env.local",
        "certs/dev.pem",
        "node_modules/a/.env",
        ".claude/settings.local.json",
        "notes.md",
    ]);
    let files = ignored_files(&project.path()).await.unwrap();
    let files: Vec<_> = files
        .iter()
        .map(|(file, on)| (file.as_str(), *on))
        .collect();
    let expected = [
        (".claude/settings.local.json", false),
        (".env.local", true),
        ("certs/dev.pem", false),
    ];
    assert_eq!(files, expected);
}

#[tokio::test]
async fn a_choice_is_kept_in_the_projects_own_include_file_beside_its_patterns() {
    let project = Project::new(&[
        ".env.local",
        ".env.test",
        "certs/dev.pem",
        "node_modules/a/.env",
    ]);
    let path = project.path();
    keep_ignored(&path, &owned(&["certs/dev.pem"]))
        .await
        .unwrap();
    assert_eq!(project.ticked().await, ["certs/dev.pem"]);

    project.write(INCLUDE_FILE, "# secrets\n.env*\n");
    assert_eq!(project.ticked().await, [".env.local", ".env.test"]);
    let wanted = owned(&[".env.local", "certs/dev.pem"]);
    keep_ignored(&path, &wanted).await.unwrap();
    assert_eq!(project.ticked().await, wanted);
    let text = std::fs::read_to_string(project.root().join(INCLUDE_FILE)).unwrap();
    assert!(text.starts_with("# secrets\n.env*\n"), "{text}");

    let all = owned(&[".env.local", ".env.test", "certs/dev.pem"]);
    keep_ignored(&path, &all).await.unwrap();
    assert_eq!(project.ticked().await, all);
}

#[tokio::test]
async fn copies_only_ignored_files_of_the_project_and_says_why_one_was_not() {
    let project = Project::new(&[".env.local", ".env.locked", "certs/dev.pem", "notes.md"]);
    std::fs::write(project.dir.path().join("outside"), "secret").unwrap();
    symlink("../outside", project.root().join(".env.link")).unwrap();
    let locked = project.root().join(".env.locked");
    std::fs::set_permissions(locked, PermissionsExt::from_mode(0o000)).unwrap();
    let tree = project.worktree();
    let asked = owned(&[
        ".env.local",
        "certs/dev.pem",
        ".env.locked",
        ".env.link",
        ".env.gone",
        "notes.md",
        "../outside",
        ".git/config",
    ]);

    let failures = copy_ignored(
        &project.path(),
        tree.to_str().unwrap(),
        Path::new(""),
        &asked,
    )
    .await;

    let read = |file: &str| std::fs::read_to_string(tree.join(file)).ok();
    assert_eq!(read(".env.local").as_deref(), Some(".env.local"));
    assert_eq!(read("certs/dev.pem").as_deref(), Some("certs/dev.pem"));
    let mut why: Vec<_> = failures
        .iter()
        .map(|failure| (failure.file.as_str(), failure.reason.as_str()))
        .collect();
    why.sort_unstable();
    let expected = [
        ("../outside", "It is not in this project."),
        (".env.gone", "It is no longer in your folder."),
        (".env.link", "It is a link that leads out of the project."),
        (".env.locked", "No permission to read it."),
        (".git/config", "It is not in this project."),
        ("notes.md", "Git doesn’t ignore it."),
    ];
    assert_eq!(why, expected);
    let names = std::fs::read_dir(&tree)
        .unwrap()
        .map(|entry| entry.unwrap().file_name());
    let mut names: Vec<_> = names.collect();
    names.sort();
    assert_eq!(names, [".env.local", ".git", ".gitignore", "certs"]);
}

#[tokio::test]
async fn nothing_goes_through_a_link_or_onto_a_branch_that_would_commit_it() {
    let project = Project::new(&["certs/dev.pem", ".env.local"]);
    let tree = project.worktree();
    let elsewhere = project.dir.path().join("elsewhere");
    std::fs::create_dir(&elsewhere).unwrap();
    symlink(&elsewhere, tree.join("certs")).unwrap();
    std::fs::write(tree.join(".gitignore"), "certs\ncerts/\n").unwrap();

    let asked = owned(&["certs/dev.pem", ".env.local"]);
    let failures = copy_ignored(
        &project.path(),
        tree.to_str().unwrap(),
        Path::new(""),
        &asked,
    )
    .await;

    assert_eq!(failures.len(), 2, "{failures:?}");
    assert_eq!(std::fs::read_dir(elsewhere).unwrap().count(), 0);
    assert!(!tree.join(".env.local").exists());
}

/// Git reads an exclude file, and the patterns in it, from the repository's root.
#[tokio::test]
async fn a_project_inside_a_repository_keeps_its_choice_and_gets_its_files_in_its_own_folder() {
    let project = Project::new(&[
        ".env",
        "apps/web/.env.local",
        "apps/web/.env.test",
        "apps/web/certs/dev.pem",
    ]);
    let web = project.root().join("apps/web");
    let web = web.to_str().unwrap();
    let ticked = || async { default_copies(web).await.unwrap() };
    assert_eq!(ticked().await, [".env.local", ".env.test"]);

    let wanted = owned(&[".env.local", "certs/dev.pem"]);
    keep_ignored(web, &wanted).await.unwrap();
    assert_eq!(ticked().await, wanted);
    project.write("apps/web/.worktreeinclude", ".env*\n");
    keep_ignored(web, &wanted).await.unwrap();
    assert_eq!(ticked().await, wanted);

    let tree = project.worktree();
    let folder = folder_in_repository(web).await.unwrap();
    let failures = copy_ignored(web, tree.to_str().unwrap(), &folder, &wanted).await;
    assert_eq!(failures, []);
    assert!(tree.join("apps/web/.env.local").exists());
    assert!(tree.join("apps/web/certs/dev.pem").exists());
    assert!(!tree.join(".env.local").exists());
}
