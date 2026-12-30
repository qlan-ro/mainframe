use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::process::{Command, Stdio};

use super::*;
use crate::personal_worker::store::random_hex;

struct ScratchHome(PathBuf);

impl ScratchHome {
    fn new() -> Self {
        let home = std::env::temp_dir().join(format!("mfw-prov-{}", random_hex(8)));
        std::fs::create_dir_all(home.join(".local/bin")).unwrap();
        Self(home)
    }

    /// A stand-in CLI in the directory the official installers use.
    fn stub(&self, name: &str, body: &str) {
        let path = self.0.join(".local/bin").join(name);
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    fn run(&self, args: &[&str]) -> String {
        let mut child = Command::new("/bin/sh")
            .args(["-s", "--"])
            .args(args)
            .env_clear()
            .env("HOME", &self.0)
            .env("PATH", "/usr/bin:/bin")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        std::io::Write::write_all(child.stdin.as_mut().unwrap(), SCRIPT.as_bytes()).unwrap();
        String::from_utf8(child.wait_with_output().unwrap().stdout).unwrap()
    }
}

impl Drop for ScratchHome {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn status(provider: Provider, version: Option<&str>, account: Account) -> ProviderStatus {
    ProviderStatus {
        provider,
        installed: version.is_some(),
        version: version.map(str::to_string),
        account,
    }
}

#[test]
fn the_script_is_valid_posix_shell() {
    let ok = Command::new("/bin/sh")
        .args(["-n", "-c", SCRIPT])
        .status()
        .unwrap();
    assert!(ok.success());
}

#[test]
fn check_reports_each_cli_and_account_without_their_output() {
    let home = ScratchHome::new();
    home.stub(
        "claude",
        r#"case "$1" in --version) echo "2.1.346 (Claude Code)" ;; auth) echo '{"email":"dev@example.com"}'; exit 0 ;; esac"#,
    );
    home.stub(
        "codex",
        r#"case "$1" in --version) echo "codex-cli 0.177.3" ;; login) echo "Not logged in" >&2; exit 1 ;; esac"#,
    );

    let reply = home.run(&["check"]);

    assert!(!reply.contains("example.com"), "{reply}");
    assert_eq!(
        parse_statuses(&reply).unwrap(),
        [
            status(Provider::Claude, Some("2.1.346"), Account::SignedIn),
            status(Provider::Codex, Some("0.177.3"), Account::SignedOut),
        ]
    );
}

#[test]
fn check_on_a_fresh_login_reports_both_missing() {
    let reply = ScratchHome::new().run(&["check"]);
    assert_eq!(
        parse_statuses(&reply).unwrap(),
        [
            status(Provider::Claude, None, Account::Unknown),
            status(Provider::Codex, None, Account::Unknown),
        ]
    );
}

#[test]
fn install_leaves_an_existing_cli_alone() {
    let home = ScratchHome::new();
    home.stub("curl", "touch \"$HOME/curl-ran\"; exit 1");
    home.stub(
        "codex",
        r#"[ "$1" = --version ] && echo "codex-cli 0.177.3"; exit 0"#,
    );

    let reply = home.run(&["install", "codex"]);

    assert!(!home.0.join("curl-ran").exists());
    assert_eq!(
        parse_installed(&reply, Provider::Codex).unwrap(),
        status(Provider::Codex, Some("0.177.3"), Account::SignedIn)
    );
}

#[test]
fn install_runs_only_the_official_installer() {
    let home = ScratchHome::new();
    // Records its arguments and serves an installer that drops a codex CLI.
    home.stub(
        "curl",
        r##"echo "$@" > "$HOME/curl-args"
while [ "$#" -gt 1 ]; do [ "$1" = -o ] && out="$2"; shift; done
printf '%s\n' 'printf "#!/bin/sh\necho codex-cli 0.2.0\nexit 1\n" > "$HOME/.local/bin/codex"' 'chmod 755 "$HOME/.local/bin/codex"' > "$out""##,
    );

    let reply = home.run(&["install", "codex"]);

    if cfg!(target_os = "linux") {
        let args = std::fs::read_to_string(home.0.join("curl-args")).unwrap();
        assert!(
            args.trim_end()
                .ends_with("https://chatgpt.com/codex/install.sh"),
            "{args}"
        );
        assert_eq!(
            parse_installed(&reply, Provider::Codex).unwrap(),
            status(Provider::Codex, Some("0.2.0"), Account::SignedOut)
        );
        let leftovers =
            std::fs::read_dir(home.0.join(".mainframe-personal-worker/incoming")).unwrap();
        assert_eq!(leftovers.count(), 0);
    } else {
        assert_eq!(
            parse_installed(&reply, Provider::Codex),
            Err(WorkerError::UnsupportedHost)
        );
    }
}

#[test]
fn the_script_rejects_unknown_providers_and_extra_arguments() {
    let home = ScratchHome::new();
    for args in [
        &["install", "gemini"][..],
        &["install"],
        &["check", "x"],
        &["login", "claude"],
    ] {
        let reply = home.run(args);
        assert!(
            reply.trim_end().starts_with("fail bad-"),
            "{args:?}: {reply}"
        );
    }
}

#[test]
fn replies_outside_the_fixed_shape_are_rejected() {
    let unexpected = Err(WorkerError::Remote("unexpected-reply".into()));
    for (name, reply) in [
        ("no ok", "provider claude installed 1.0.0 signed-in\n"),
        ("empty ok", "ok\n"),
        (
            "stray text",
            "welcome!\nprovider claude installed 1.0.0 signed-in\nok\n",
        ),
        (
            "unsafe version",
            "provider claude installed 1.0;rm signed-in\nok\n",
        ),
        (
            "unknown provider",
            "provider gemini installed 1.0.0 signed-in\nok\n",
        ),
        (
            "missing but signed in",
            "provider codex missing - signed-in\nok\n",
        ),
    ] {
        assert_eq!(parse_statuses(reply), unexpected, "{name}");
    }
}

#[test]
fn failures_map_to_fixed_errors() {
    for (reply, expected) in [
        ("fail missing-curl\n", WorkerError::InstallerUnavailable),
        ("fail install-failed\n", WorkerError::ProviderInstallFailed),
        ("fail download-failed\n", WorkerError::ProviderInstallFailed),
        ("fail root-login\n", WorkerError::RootLogin),
    ] {
        assert_eq!(parse_statuses(reply), Err(expected), "{reply}");
    }
    let claude = "provider claude installed 1.0.0 signed-in\nok\n";
    assert!(parse_installed(claude, Provider::Codex).is_err());
}
