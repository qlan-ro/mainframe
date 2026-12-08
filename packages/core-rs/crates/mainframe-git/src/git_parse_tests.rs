use super::*;

fn err(stderr: &str) -> GitExecError {
    GitExecError::Failed {
        command: "status".to_string(),
        code: Some(128),
        stderr: stderr.to_string(),
    }
}

pub(super) fn diff(status: &str, path: &str) -> DiffEntry {
    DiffEntry {
        status: status.to_string(),
        path: path.to_string(),
        old_path: None,
    }
}

pub(super) fn diff_renamed(status: &str, path: &str, old_path: &str) -> DiffEntry {
    DiffEntry {
        status: status.to_string(),
        path: path.to_string(),
        old_path: Some(old_path.to_string()),
    }
}

#[test]
fn is_not_git_repo_true_for_not_a_git_repository() {
    let e = err("fatal: not a git repository (or any of the parent directories): .git");
    assert!(is_not_git_repo(&e));
}

#[test]
fn is_not_git_repo_false_for_other_errors() {
    let e = err("Permission denied");
    assert!(!is_not_git_repo(&e));
}

#[test]
fn parse_diff_name_status_z_reads_each_status() {
    assert_eq!(
        parse_diff_name_status_z("M\0src/foo.ts\0A\0src/new.ts\0D\0src/gone.ts\0"),
        vec![
            diff("M", "src/foo.ts"),
            diff("A", "src/new.ts"),
            diff("D", "src/gone.ts")
        ]
    );
}

#[test]
fn parse_diff_name_status_z_renames_and_copies_carry_old_path() {
    assert_eq!(
        parse_diff_name_status_z("R100\0src/old.ts\0src/new.ts\0C075\0a.ts\0b.ts\0M\0c.ts\0"),
        vec![
            diff_renamed("R", "src/new.ts", "src/old.ts"),
            diff_renamed("C", "b.ts", "a.ts"),
            diff("M", "c.ts")
        ]
    );
}

#[test]
fn parse_diff_name_status_z_keeps_paths_verbatim() {
    // The newline format would print `"caf\303\251 \"x\".txt"`.
    assert_eq!(
        parse_diff_name_status_z("A\0café \"x\"\ttab.txt\0"),
        vec![diff("A", "café \"x\"\ttab.txt")]
    );
}

#[test]
fn parse_diff_name_status_z_empty_and_truncated() {
    assert_eq!(parse_diff_name_status_z(""), Vec::<DiffEntry>::new());
    assert_eq!(parse_diff_name_status_z("M\0"), Vec::<DiffEntry>::new());
}
