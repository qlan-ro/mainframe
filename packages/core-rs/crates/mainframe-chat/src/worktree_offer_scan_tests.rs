use super::*;
use mainframe_services::workspace::WorktreeEntry;
use std::collections::{BTreeSet, HashSet};

fn entry(path: &str, branch: Option<&str>) -> WorktreeEntry {
    WorktreeEntry {
        path: path.to_string(),
        branch: branch.map(str::to_string),
    }
}

fn set(paths: &[&str]) -> HashSet<String> {
    paths.iter().map(|p| p.to_string()).collect()
}

fn pending_set(paths: &[&str]) -> BTreeSet<String> {
    paths.iter().map(|p| p.to_string()).collect()
}

fn raised(path: &str, branch: Option<&str>) -> (String, Option<String>) {
    (path.to_string(), branch.map(str::to_string))
}

fn no_raise() -> Vec<(String, Option<String>)> {
    Vec::new()
}

fn no_expire() -> Vec<String> {
    Vec::new()
}

/// Owns the borrowed inputs so each test can set only the fields it cares about.
struct Fixture {
    main: String,
    baseline: HashSet<String>,
    current: Vec<WorktreeEntry>,
    chat: Option<String>,
    dismissed: HashSet<String>,
    others: HashSet<String>,
    pending: BTreeSet<String>,
}

impl Fixture {
    fn new() -> Self {
        Self {
            main: "/repo".to_string(),
            baseline: HashSet::new(),
            current: Vec::new(),
            chat: None,
            dismissed: HashSet::new(),
            others: HashSet::new(),
            pending: BTreeSet::new(),
        }
    }

    fn inputs(&self) -> ScanInputs<'_> {
        ScanInputs {
            main_worktree_path: &self.main,
            baseline: &self.baseline,
            current: &self.current,
            chat_worktree_path: self.chat.as_deref(),
            dismissed: &self.dismissed,
            other_chat_worktrees: &self.others,
            pending: &self.pending,
        }
    }
}

#[test]
fn raises_a_detached_worktree_with_no_branch_name() {
    let mut f = Fixture::new();
    f.baseline = set(&["/repo"]);
    f.current = vec![
        entry("/repo", Some("refs/heads/main")),
        entry("/repo/.worktrees/detached", None),
    ];

    let out = scan(f.inputs());

    assert_eq!(out.raise, vec![raised("/repo/.worktrees/detached", None)]);
    assert_eq!(out.expire, no_expire());
}

#[test]
fn never_raises_the_main_worktree_path_even_when_it_is_absent_from_the_baseline() {
    let mut f = Fixture::new();
    f.current = vec![
        entry("/repo", Some("refs/heads/main")),
        entry("/repo/.worktrees/x", Some("refs/heads/feat/x")),
    ];

    let out = scan(f.inputs());

    assert_eq!(
        out.raise,
        vec![raised("/repo/.worktrees/x", Some("feat/x"))]
    );
    assert_eq!(out.expire, no_expire());
}

#[test]
fn does_not_raise_a_path_that_is_already_pending() {
    let mut f = Fixture::new();
    f.baseline = set(&["/repo"]);
    f.pending = pending_set(&["/repo/.worktrees/x"]);
    f.current = vec![
        entry("/repo", Some("refs/heads/main")),
        entry("/repo/.worktrees/x", Some("refs/heads/feat/x")),
        entry("/repo/.worktrees/y", Some("refs/heads/feat/y")),
    ];

    let out = scan(f.inputs());

    assert_eq!(
        out.raise,
        vec![raised("/repo/.worktrees/y", Some("feat/y"))]
    );
    assert_eq!(out.expire, no_expire());
}

#[test]
fn never_raises_a_dismissed_path() {
    let mut f = Fixture::new();
    f.baseline = set(&["/repo"]);
    f.dismissed = set(&["/repo/.worktrees/nope"]);
    f.current = vec![
        entry("/repo", Some("refs/heads/main")),
        entry("/repo/.worktrees/nope", Some("refs/heads/feat/nope")),
    ];

    let out = scan(f.inputs());

    assert_eq!(out.raise, no_raise());
    assert_eq!(out.expire, no_expire());
}

#[test]
fn expires_only_the_pending_paths_that_are_gone_from_the_current_list() {
    let mut f = Fixture::new();
    f.baseline = set(&["/repo", "/repo/.worktrees/still"]);
    f.pending = pending_set(&["/repo/.worktrees/gone", "/repo/.worktrees/still"]);
    f.current = vec![
        entry("/repo", Some("refs/heads/main")),
        entry("/repo/.worktrees/still", Some("refs/heads/feat/still")),
    ];

    let out = scan(f.inputs());

    assert_eq!(out.raise, no_raise());
    assert_eq!(out.expire, vec!["/repo/.worktrees/gone".to_string()]);
}

#[test]
fn raises_nothing_and_expires_everything_pending_when_git_fails_and_current_is_empty() {
    let mut f = Fixture::new();
    f.baseline = set(&["/repo"]);
    f.pending = pending_set(&["/repo/.worktrees/a", "/repo/.worktrees/b"]);

    let out = scan(f.inputs());

    assert_eq!(out.raise, no_raise());
    assert_eq!(
        out.expire,
        vec![
            "/repo/.worktrees/a".to_string(),
            "/repo/.worktrees/b".to_string()
        ]
    );
}
