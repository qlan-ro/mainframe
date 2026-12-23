use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use super::*;
use crate::personal_worker::release::sha256_hex;
use crate::personal_worker::store::random_hex;

struct ScratchHome(PathBuf);

impl ScratchHome {
    fn new() -> Self {
        let home = std::env::temp_dir().join(format!("mfw-test-{}", random_hex(8)));
        let root = home.join(".mainframe-personal-worker");
        for dir in ["releases", "incoming"] {
            std::fs::create_dir_all(root.join(dir)).unwrap();
        }
        Self(home)
    }

    fn root(&self) -> PathBuf {
        self.0.join(".mainframe-personal-worker")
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

    /// Places an archive shaped like build-standalone.sh output in the upload folder.
    fn upload(&self, marker: &str) -> (String, String) {
        let build = self.0.join(format!("build-{}", random_hex(4)));
        let bin = build.join("mainframe-daemon-linux-x64/bin");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(bin.join("mainframe-daemon"), marker).unwrap();
        let nonce = random_hex(32);
        let archive = self.root().join(format!("incoming/{nonce}.tar.gz"));
        let status = Command::new("tar")
            .arg("-czf")
            .arg(&archive)
            .arg("-C")
            .arg(&build)
            .arg("mainframe-daemon-linux-x64")
            .status()
            .unwrap();
        assert!(status.success());
        (nonce, sha256_hex(&std::fs::read(&archive).unwrap()))
    }
}

impl Drop for ScratchHome {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn daemon_bytes(root: &Path, version: &str) -> String {
    std::fs::read_to_string(root.join(format!("releases/{version}/bin/mainframe-daemon"))).unwrap()
}

#[test]
fn the_script_is_valid_posix_shell() {
    let status = Command::new("/bin/sh")
        .args(["-n", "-c", SCRIPT])
        .status()
        .unwrap();
    assert!(status.success());
}

#[test]
fn install_verifies_the_digest_on_the_server_and_never_overwrites_a_release() {
    let home = ScratchHome::new();
    let (nonce, sha) = home.upload("first");
    assert_eq!(
        home.run(&["install", "2.4.0", &sha, &nonce]).trim(),
        "ok installed"
    );
    assert_eq!(daemon_bytes(&home.root(), "2.4.0"), "first");
    assert!(!home
        .root()
        .join(format!("incoming/{nonce}.tar.gz"))
        .exists());

    let (retry_nonce, retry_sha) = home.upload("second");
    assert_eq!(
        home.run(&["install", "2.4.0", &retry_sha, &retry_nonce])
            .trim(),
        "ok installed"
    );
    assert_eq!(daemon_bytes(&home.root(), "2.4.0"), "first");
    assert!(!home
        .root()
        .join(format!("incoming/{retry_nonce}.tar.gz"))
        .exists());
}

#[test]
fn install_refuses_a_mismatched_upload_or_an_unfinished_release_folder() {
    let home = ScratchHome::new();
    let (nonce, _) = home.upload("tampered");
    let other = "0".repeat(64);
    assert_eq!(
        failure_reason(&home.run(&["install", "2.4.1", &other, &nonce])),
        Some("digest-mismatch")
    );
    assert!(!home.root().join("releases/2.4.1").exists());

    std::fs::create_dir_all(home.root().join("releases/2.4.2")).unwrap();
    let (nonce, sha) = home.upload("new");
    assert_eq!(
        failure_reason(&home.run(&["install", "2.4.2", &sha, &nonce])),
        Some("incomplete-release")
    );
    assert!(!home.root().join("releases/2.4.2/bin").exists());
}

#[test]
fn the_script_rejects_unexpected_arguments() {
    let home = ScratchHome::new();
    for args in [
        vec!["install", "2.4.0;id", &"a".repeat(64), &"b".repeat(64)],
        vec!["install", "2.4.0", "../../etc", &"b".repeat(64)],
        vec!["start", "2.4.0", "80"],
        vec!["pair"],
        vec!["pair", "42;id"],
        vec!["uninstall"],
    ] {
        let reason = failure_reason(&home.run(&args)).map(str::to_string);
        assert!(
            matches!(reason.as_deref(), Some("bad-args" | "bad-op")),
            "{args:?}: {reason:?}"
        );
    }
}

#[test]
fn pairing_needs_the_worker_the_mac_verified() {
    let home = ScratchHome::new();
    assert_eq!(
        failure_reason(&home.run(&["pair", "4242"])),
        Some("not-running")
    );
    assert_eq!(
        parse_pairing_code("ok code K7Q2ZP\n", "2.4.0"),
        Ok("K7Q2ZP".into())
    );
    for (reply, expected) in [
        ("ok code k7q2zp", WorkerError::PairingFailed),
        ("ok code K7Q2ZP extra", WorkerError::PairingFailed),
        ("fail not-running", WorkerError::WorkerUnreachable),
        ("fail listener-not-owned", WorkerError::ListenerNotVerified),
        ("fail pairing-failed", WorkerError::PairingFailed),
    ] {
        assert_eq!(
            parse_pairing_code(reply, "2.4.0"),
            Err(expected),
            "{reply:?}"
        );
    }
}

#[test]
fn replies_map_to_results_and_failures() {
    let prepared = parse_prepared("motd noise\nok arm64 missing\n", "2.4.0").unwrap();
    assert_eq!(
        prepared,
        Prepared {
            arch: Arch::Arm64,
            installed: false
        }
    );
    assert_eq!(
        parse_running("ok running 4242 40001 2.4.0", "2.4.0"),
        Ok(Running {
            pid: 4242,
            port: 40001,
            release: "2.4.0".into()
        })
    );
    for (reply, expected) in [
        ("fail root-login", WorkerError::RootLogin),
        ("fail listener-not-owned", WorkerError::ListenerNotVerified),
        (
            "fail incomplete-release",
            WorkerError::IncompleteRelease("2.4.0".into()),
        ),
        ("fail port-busy", WorkerError::Remote("port-busy".into())),
        (
            "fail <script>",
            WorkerError::Remote("unexpected-reply".into()),
        ),
        ("ok running 4242 40001", unexpected()),
        ("ok mips missing", WorkerError::UnsupportedHost),
        ("", WorkerError::Remote("unexpected-reply".into())),
    ] {
        let result = parse_prepared(reply, "2.4.0")
            .err()
            .or(parse_running(reply, "2.4.0").err());
        assert_eq!(result, Some(expected), "{reply:?}");
    }
}

/// The reply to `start requested` while `running` serves, and whether that still runs.
fn start_over(running: &str, requested: &str) -> (String, bool) {
    let home = ScratchHome::new();
    let release = home.root().join(format!("releases/{requested}"));
    std::fs::create_dir_all(&release).unwrap();
    std::fs::create_dir_all(home.root().join("run")).unwrap();
    std::fs::write(release.join(".complete"), "").unwrap();
    std::fs::write(home.root().join("run/port"), "40001").unwrap();
    let (functions, _) = SCRIPT.split_once("\nop=").unwrap();
    let script = format!(
        "{functions}
        old=$(sh -c 'sleep 60 >/dev/null 2>&1 & echo $!')
        running_pid() {{ say $old; }}
        running_release() {{ say {running}; }}
        owns_port() {{ :; }}
        listening_inode() {{ return 1; }}
        launch() {{ say 4242; }}
        start_daemon {requested} 40001 | sed \"s/ $old / old /\"
        if kill $old 2>/dev/null; then say alive; fi"
    );
    let output = Command::new("/bin/sh")
        .args(["-c", &script])
        .env_clear()
        .env("HOME", &home.0)
        .env("PATH", "/usr/bin:/bin")
        .output()
        .unwrap();
    let text = String::from_utf8(output.stdout).unwrap();
    let (reply, rest) = text.split_once('\n').unwrap();
    (reply.into(), rest == "alive\n")
}

#[test]
fn start_replaces_an_older_release_and_never_a_newer_one() {
    for (running, requested, reply, old_alive) in [
        ("2.3.0", "2.4.0", "ok started 4242 40001 2.4.0", false),
        ("2.9.0", "2.10.0", "ok started 4242 40001 2.10.0", false),
        ("2.4.0-rc.1", "2.4.0", "ok started 4242 40001 2.4.0", false),
        ("2.4.0", "2.4.0", "ok running old 40001 2.4.0", true),
        ("2.5.0", "2.4.0", "ok running old 40001 2.5.0", true),
    ] {
        assert_eq!(
            start_over(running, requested),
            (reply.to_string(), old_alive),
            "{running} -> {requested}"
        );
    }
}

#[test]
fn the_daemon_is_told_where_provider_installers_put_their_clis() {
    let home = ScratchHome::new();
    let bin = home.root().join("releases/2.4.0/bin");
    std::fs::create_dir_all(&bin).unwrap();
    let seen = home.0.join("daemon-env");
    let daemon = bin.join("mainframe-daemon");
    std::fs::write(
        &daemon,
        format!(
            "#!/bin/sh\nenv > '{}.tmp'\nmv '{0}.tmp' '{0}'\n",
            seen.display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&daemon, std::os::unix::fs::PermissionsExt::from_mode(0o700)).unwrap();
    std::fs::create_dir_all(home.root().join("data")).unwrap();
    std::fs::create_dir_all(home.root().join("logs")).unwrap();
    let (functions, _) = SCRIPT.split_once("\nop=").unwrap();
    let status = Command::new("/bin/sh")
        .args(["-c", &format!("{functions}\nlaunch 2.4.0 40001 >/dev/null")])
        .env_clear()
        .env("HOME", &home.0)
        .env("PATH", "/usr/bin:/bin")
        .status()
        .unwrap();
    assert!(status.success());
    for _ in 0..100 {
        if seen.exists() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    let env = std::fs::read_to_string(&seen).unwrap();
    let dirs = home.0.join(".local/bin");
    let expected = format!("MAINFRAME_PROVIDER_BIN_DIRS={}", dirs.display());
    assert!(env.lines().any(|line| line == expected), "{env}");
}
