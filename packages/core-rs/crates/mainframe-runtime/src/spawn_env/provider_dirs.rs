//! Bin dirs a provider installer writes to, named by whoever launches the
//! daemon. A personal worker's daemon starts before `~/.local/bin` exists, and
//! a login profile adds that dir to `PATH` only when it exists, so the probed
//! `PATH` would never see a CLI installed later.

use std::ffi::OsStr;
use std::path::PathBuf;

/// Set by the personal-worker launch script; unset for every other daemon.
pub const PROVIDER_BIN_DIRS_ENV: &str = "MAINFRAME_PROVIDER_BIN_DIRS";

/// `path` led by the absolute dirs in `dirs`, each listed once.
pub(super) fn lead_with(path: &str, dirs: &OsStr) -> String {
    let mut leading: Vec<PathBuf> = Vec::new();
    for dir in std::env::split_paths(dirs).filter(|dir| dir.is_absolute()) {
        if !leading.contains(&dir) {
            leading.push(dir);
        }
    }
    if leading.is_empty() {
        return path.to_string();
    }
    let rest = std::env::split_paths(path).filter(|dir| !leading.contains(dir));
    std::env::join_paths(leading.iter().cloned().chain(rest))
        .map(|joined| joined.to_string_lossy().into_owned())
        .unwrap_or_else(|_| path.to_string())
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::super::ResolvedPath;
    use super::*;
    use crate::test_support::write_shell_script;

    #[test]
    fn named_dirs_lead_the_path_once() {
        for (name, path, dirs, expected) in [
            (
                "absent dir",
                "/usr/bin:/bin",
                "/h/.local/bin",
                "/h/.local/bin:/usr/bin:/bin",
            ),
            (
                "present dir moves first",
                "/usr/bin:/h/.local/bin",
                "/h/.local/bin",
                "/h/.local/bin:/usr/bin",
            ),
            ("order kept", "/usr/bin", "/a:/b:/a", "/a:/b:/usr/bin"),
            (
                "relative and empty ignored",
                "/usr/bin",
                "bin::",
                "/usr/bin",
            ),
            ("nothing named", "/usr/bin", "", "/usr/bin"),
        ] {
            assert_eq!(lead_with(path, OsStr::new(dirs)), expected, "{name}");
        }
    }

    #[test]
    fn a_daemon_without_named_dirs_keeps_its_path() {
        let resolved = ResolvedPath::from_value("/usr/bin:/bin").lead_with_provider_dirs(None);
        assert_eq!(resolved.as_str(), "/usr/bin:/bin");
    }

    fn install(bin_dir: &std::path::Path, name: &str) -> PathBuf {
        std::fs::create_dir_all(bin_dir).unwrap();
        let bin = bin_dir.join(name);
        write_shell_script(&bin, &format!("echo synthetic-{name}\n")).unwrap();
        bin
    }

    #[tokio::test]
    async fn a_provider_installed_after_boot_is_found_and_spawned() {
        let scratch = tempfile::tempdir().unwrap();
        let shell = scratch.path().join("profile-shell");
        write_shell_script(&shell, "PATH=/usr/bin:/bin\neval \"$2\"\n").unwrap();
        let local_bin = scratch.path().join("home/.local/bin");

        let resolved =
            ResolvedPath::resolve_with(None, shell.to_str().unwrap(), Duration::from_secs(5))
                .await
                .lead_with_provider_dirs(Some(local_bin.as_os_str()));
        assert_eq!(resolved.find("claude"), None);

        let claude = install(&local_bin, "claude");
        install(&local_bin, "codex");
        assert_eq!(resolved.find("claude"), Some(claude));

        let spawned = crate::process::cli_command("claude", &resolved)
            .output()
            .await
            .unwrap();
        assert_eq!(
            String::from_utf8_lossy(&spawned.stdout).trim(),
            "synthetic-claude"
        );

        let mut child = tokio::process::Command::new("/bin/sh");
        child.args(["-c", "codex"]);
        resolved.apply(&mut child);
        let nested = child.output().await.unwrap();
        assert_eq!(
            String::from_utf8_lossy(&nested.stdout).trim(),
            "synthetic-codex"
        );
    }
}
