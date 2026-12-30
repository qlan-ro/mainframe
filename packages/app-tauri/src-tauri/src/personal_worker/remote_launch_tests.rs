//! What the script's launchers hand to the processes they start.

use super::*;

/// Runs `call` after the script's own functions, against a release whose
/// `binary` writes the environment it was given, and returns that environment.
fn env_seen_by(home: &ScratchHome, root: &Path, binary: &str, args: &str, call: &str) -> String {
    let bin = root.join("releases/2.4.0/bin");
    for dir in [
        &bin,
        &root.join("data"),
        &root.join("logs"),
        &root.join("run"),
    ] {
        std::fs::create_dir_all(dir).unwrap();
    }
    let seen = home.0.join(format!("{binary}-env"));
    let program = bin.join(binary);
    std::fs::write(
        &program,
        format!(
            "#!/bin/sh\nenv > '{}.tmp'\nmv '{0}.tmp' '{0}'\n",
            seen.display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(
        &program,
        std::os::unix::fs::PermissionsExt::from_mode(0o700),
    )
    .unwrap();
    let (functions, _) = SCRIPT.split_once("\nop=").unwrap();
    let status = Command::new("/bin/sh")
        .args(["-c", &format!("{functions}\n{call} >/dev/null"), "sh"])
        .args(args.split_whitespace())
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
    std::fs::read_to_string(&seen).unwrap()
}

#[test]
fn a_personal_daemon_requires_sign_in_and_finds_the_provider_clis() {
    let home = ScratchHome::new();
    let env = env_seen_by(
        &home,
        &home.root(),
        "mainframe-daemon",
        "",
        "launch 2.4.0 40001",
    );
    let clis = format!(
        "MAINFRAME_PROVIDER_BIN_DIRS={}/.local/bin",
        home.0.display()
    );
    for expected in [clis.as_str(), "MAINFRAME_STRICT_AUTH=1"] {
        assert!(
            env.lines().any(|line| line == expected),
            "{expected}: {env}"
        );
    }
}

#[test]
fn a_personal_daemon_learns_the_cloud_address_only_when_there_is_one() {
    for (address, expected) in [
        (
            "https://cloud.example.com",
            Some("https://cloud.example.com"),
        ),
        ("", None),
    ] {
        let home = ScratchHome::new();
        let call = format!("CLOUD_URL='{address}'; launch 2.4.0 40001");
        let env = env_seen_by(&home, &home.root(), "mainframe-daemon", "", &call);
        let found = env
            .lines()
            .find_map(|line| line.strip_prefix("MAINFRAME_BRANCH_CLOUD_URL="));
        assert_eq!(found, expected, "{env}");
    }
}

#[test]
fn a_project_workers_processes_get_its_own_home_and_cloud_records() {
    let home = ScratchHome::new();
    let id = "0a".repeat(16);
    let root = home.0.join(".mainframe-project-workers").join(&id);
    let set = "PROJECT_ID=p1 WORKER_ID=w1 WORKSPACE_ID=s1 CLOUD_URL=https://cloud.example.com";
    for (binary, launch, own) in [
        (
            "mainframe-daemon",
            "launch_workspace 2.4.0 40001",
            "MAINFRAME_QUEUE_CLOUD_URL=https://cloud.example.com",
        ),
        (
            "mainframe-worker-gateway",
            "launch_gateway 2.4.0 40002",
            "MAINFRAME_GATEWAY_PORT=40002",
        ),
    ] {
        let call = format!("{set}; {launch}");
        let env = env_seen_by(&home, &root, binary, &format!("project {id}"), &call);
        let own_home = format!("HOME={}/home", root.display());
        for expected in [
            own_home.as_str(),
            own,
            "MAINFRAME_WORKER_PROJECT_ID=p1",
            "MAINFRAME_WORKER_ID=w1",
            "MAINFRAME_WORKSPACE_ID=s1",
            "MAINFRAME_GATEWAY_SOCKET=../run/daemon.sock",
            &format!(
                "MAINFRAME_GATEWAY_KEY_FILE={}/run/gateway.key",
                root.display()
            ),
            &format!(
                "MAINFRAME_QUEUE_CREDENTIAL_FILE={}/run/queue.credential",
                root.display()
            ),
        ] {
            assert!(
                env.lines().any(|line| line == expected),
                "{expected}: {env}"
            );
        }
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
        has_systemd() {{ return 1; }}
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
        (
            "2.3.0",
            "2.4.0",
            "ok started 4242 40001 2.4.0 unsupported",
            false,
        ),
        (
            "2.9.0",
            "2.10.0",
            "ok started 4242 40001 2.10.0 unsupported",
            false,
        ),
        (
            "2.4.0-rc.1",
            "2.4.0",
            "ok started 4242 40001 2.4.0 unsupported",
            false,
        ),
        (
            "2.4.0",
            "2.4.0",
            "ok running old 40001 2.4.0 unsupported",
            true,
        ),
        (
            "2.5.0",
            "2.4.0",
            "ok running old 40001 2.5.0 unsupported",
            true,
        ),
    ] {
        assert_eq!(
            start_over(running, requested),
            (reply.to_string(), old_alive),
            "{running} -> {requested}"
        );
    }
}
