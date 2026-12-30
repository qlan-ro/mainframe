use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use super::*;
use crate::personal_worker::release::sha256_hex;
use crate::personal_worker::store::random_hex;

const FIRST: &str = "#!/bin/sh\n# first\n";

struct ScratchHome(PathBuf);

impl ScratchHome {
    fn new() -> Self {
        let temp = std::env::temp_dir().canonicalize().unwrap();
        let home = temp.join(format!("mfw-test-{}", random_hex(8)));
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
    fn upload(&self, daemon: &str) -> (String, String) {
        let build = self.0.join(format!("build-{}", random_hex(4)));
        let bin = build.join("mainframe-daemon-linux-x64/bin");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(bin.join("mainframe-daemon"), daemon).unwrap();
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
    let (nonce, sha) = home.upload(FIRST);
    assert_eq!(
        home.run(&["install", "2.4.0", &sha, &nonce]).trim(),
        "ok installed"
    );
    assert_eq!(daemon_bytes(&home.root(), "2.4.0"), FIRST);
    assert!(!home
        .root()
        .join(format!("incoming/{nonce}.tar.gz"))
        .exists());

    let (retry_nonce, retry_sha) = home.upload("#!/bin/sh\n# second\n");
    assert_eq!(
        home.run(&["install", "2.4.0", &retry_sha, &retry_nonce])
            .trim(),
        "ok installed"
    );
    assert_eq!(daemon_bytes(&home.root(), "2.4.0"), FIRST);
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
fn install_keeps_no_release_the_server_cannot_run() {
    let home = ScratchHome::new();
    let missing_glibc = "#!/lib64/ld-mainframe-test-missing.so\n";
    let refuses_version = "#!/bin/sh\n[ \"$1\" = --version ] && exit 1\nexit 0\n";
    for daemon in [missing_glibc, refuses_version] {
        let (nonce, sha) = home.upload(daemon);
        let reply = home.run(&["install", "2.4.0", &sha, &nonce]);
        assert_eq!(failure_reason(&reply), Some("cannot-run"), "{daemon}");
        assert_eq!(
            parse_installed(&reply, "2.4.0"),
            Err(WorkerError::CannotRun)
        );
        let left = std::fs::read_dir(home.root().join("releases")).unwrap();
        assert_eq!(left.count(), 0, "{daemon}");
    }
    let (nonce, sha) = home.upload(FIRST);
    let reply = home.run(&["install", "2.4.0", &sha, &nonce]);
    assert_eq!(reply.trim(), "ok installed");
}

#[test]
fn the_script_rejects_unexpected_arguments() {
    let home = ScratchHome::new();
    for args in [
        vec!["install", "2.4.0;id", &"a".repeat(64), &"b".repeat(64)],
        vec!["install", "2.4.0", "../../etc", &"b".repeat(64)],
        vec!["start", "2.4.0", "80"],
        vec!["start", "2.4.0", "40001", "http://cloud.example.com"],
        vec!["pair"],
        vec!["pair", "42;id"],
        vec!["uninstall"],
        vec!["stop", "now"],
        vec!["project", "../../etc", "prepare", "2.4.0"],
        vec![
            "workspace",
            "2.4.0",
            "40001",
            "40002",
            "p",
            "w",
            "s",
            "https://cloud.example.com",
        ],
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
        parse_running("ok running 4242 40001 2.4.0 needs-linger", "2.4.0"),
        Ok(Running {
            pid: 4242,
            port: 40001,
            release: "2.4.0".into(),
            after_reboot: AfterReboot::NeedsLinger,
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
        ("fail newer-release", WorkerError::NewerRelease),
        (
            "fail <script>",
            WorkerError::Remote("unexpected-reply".into()),
        ),
        ("ok running 4242 40001 2.4.0", unexpected()),
        ("ok running 4242 40001 2.4.0 maybe", unexpected()),
        ("ok mips missing", WorkerError::UnsupportedHost),
        ("", WorkerError::Remote("unexpected-reply".into())),
    ] {
        let result = parse_prepared(reply, "2.4.0")
            .err()
            .or(parse_running(reply, "2.4.0").err());
        assert_eq!(result, Some(expected), "{reply:?}");
    }
}

#[path = "remote_launch_tests.rs"]
mod launch;
#[cfg(target_os = "linux")]
#[path = "supervise_tests.rs"]
mod supervise;
