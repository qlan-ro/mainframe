use super::*;

use crate::test_support::write_shell_script;

#[tokio::test]
async fn the_probe_ignores_what_start_up_files_print() {
    let dir = tempfile::tempdir().unwrap();
    let shell = dir.path().join("chatty-shell");
    write_shell_script(
        &shell,
        "echo 'Welcome back'\nPATH=/probed/bin:/usr/bin\neval \"$2\"\necho 'Goodbye'\n",
    )
    .unwrap();
    assert_eq!(
        probe_login_shell(shell.to_str().unwrap(), Duration::from_secs(5))
            .await
            .as_deref(),
        Some("/probed/bin:/usr/bin")
    );
}

#[tokio::test]
async fn a_shell_that_hangs_is_abandoned_at_the_deadline() {
    let dir = tempfile::tempdir().unwrap();
    let shell = dir.path().join("hung-shell");
    write_shell_script(&shell, "exec sleep 60\n").unwrap();
    assert_eq!(
        probe_login_shell(shell.to_str().unwrap(), Duration::from_millis(200)).await,
        None
    );
}

/// A shell that records that it ran, then reports `/probed/bin`.
fn marking_shell(dir: &std::path::Path) -> (std::path::PathBuf, std::path::PathBuf) {
    let shell = dir.join("marking-shell");
    let marker = dir.join("probed");
    write_shell_script(
        &shell,
        &format!(
            "touch '{}'\nPATH=/probed/bin:/usr/bin\neval \"$2\"\n",
            marker.display()
        ),
    )
    .unwrap();
    (shell, marker)
}

#[tokio::test]
async fn a_handed_over_path_skips_the_probe() {
    let dir = tempfile::tempdir().unwrap();
    let (shell, marker) = marking_shell(dir.path());

    let resolved = ResolvedPath::resolve_with(
        Some("/handed/bin:/usr/bin".to_string()),
        shell.to_str().unwrap(),
        Duration::from_secs(5),
    )
    .await;

    assert_eq!(resolved.as_str(), "/handed/bin:/usr/bin");
    assert!(
        !marker.exists(),
        "the login shell was probed despite the handover"
    );
}

#[tokio::test]
async fn without_a_handover_the_probe_runs() {
    let dir = tempfile::tempdir().unwrap();
    let (shell, marker) = marking_shell(dir.path());

    let resolved =
        ResolvedPath::resolve_with(None, shell.to_str().unwrap(), Duration::from_secs(5)).await;

    assert_eq!(resolved.as_str(), "/probed/bin:/usr/bin");
    assert!(marker.exists(), "the login shell was not probed");
}

#[test]
fn the_handover_is_recognised_only_as_an_exact_argument() {
    assert!(shell_env_resolved_arg([
        "--sidecar-parent-pid=42",
        "--shell-env-resolved"
    ]));
    assert!(shell_env_resolved_arg(["--shell-env-resolved"]));
    assert!(!shell_env_resolved_arg(["--sidecar-parent-pid=42"]));
    assert!(!shell_env_resolved_arg(["--shell-env-resolved=1"]));
    assert!(!shell_env_resolved_arg(["status"]));
    assert!(!shell_env_resolved_arg(std::iter::empty::<&str>()));
}

#[test]
fn the_handover_needs_the_argument_and_a_path() {
    let path = Some("/opt/homebrew/bin:/usr/bin".to_string());
    assert_eq!(
        handed_over_path(true, path.clone()).as_deref(),
        Some("/opt/homebrew/bin:/usr/bin")
    );
    assert_eq!(handed_over_path(false, path), None);
    assert_eq!(handed_over_path(true, None), None);
    assert_eq!(handed_over_path(true, Some("  ".to_string())), None);
}

#[test]
fn cli_tools_are_found_on_a_handed_over_path() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().unwrap();
    let (git_dir, tools_dir) = (dir.path().join("usr-bin"), dir.path().join("local-bin"));
    for (bin_dir, name) in [
        (&git_dir, "git"),
        (&tools_dir, "claude"),
        (&tools_dir, "codex"),
    ] {
        std::fs::create_dir_all(bin_dir).unwrap();
        let bin = bin_dir.join(name);
        std::fs::write(&bin, "#!/bin/sh\n").unwrap();
        std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    let path = format!("{}:{}", tools_dir.display(), git_dir.display());
    let resolved = ResolvedPath::from_value(handed_over_path(true, Some(path)).unwrap());

    assert_eq!(resolved.find("git"), Some(git_dir.join("git")));
    assert_eq!(resolved.find("claude"), Some(tools_dir.join("claude")));
    assert_eq!(resolved.find("codex"), Some(tools_dir.join("codex")));
    assert_eq!(resolved.find("not-installed"), None);
}

#[test]
fn output_without_a_fenced_value_yields_nothing() {
    assert_eq!(fenced_path("no markers here"), None);
    assert_eq!(fenced_path("<mf-path>unterminated"), None);
    assert_eq!(fenced_path("<mf-path>  </mf-path>"), None);
}

#[test]
fn the_installers_folder_is_searched_last_and_once() {
    let home = std::path::Path::new("/home/me");
    let listed = |path| {
        let resolved = ResolvedPath::from_value(path).with_installer_dir(home);
        resolved.as_str().to_owned()
    };
    assert_eq!(listed("/usr/bin:/bin"), "/usr/bin:/bin:/home/me/.local/bin");
    let known = "/home/me/.local/bin:/usr/bin";
    assert_eq!(listed(known), known);
}
