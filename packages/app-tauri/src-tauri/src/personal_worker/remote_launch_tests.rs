//! What the script's launchers hand to the processes they start.

use super::*;

/// Runs `call` after the script's own functions, against a release whose
/// `binary` writes the environment it was given, and returns that environment.
fn env_seen_by(home: &ScratchHome, root: &Path, binary: &str, args: &str, call: &str) -> String {
    let bin = root.join("releases/2.4.0/bin");
    for dir in [&bin, &root.join("data"), &root.join("logs")] {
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
fn a_project_workers_processes_get_its_own_home_and_cloud_records() {
    let home = ScratchHome::new();
    let id = "0a".repeat(16);
    let root = home.0.join(".mainframe-project-workers").join(&id);
    let set = "PROJECT_ID=p1 WORKER_ID=w1 WORKSPACE_ID=s1 CLOUD_URL=https://cloud.example.com DAEMON_AT=40001";
    for (binary, launch, own) in [
        (
            "mainframe-daemon",
            "launch_workspace 2.4.0 40001",
            "DAEMON_PORT=40001",
        ),
        (
            "mainframe-worker-gateway",
            "launch_gateway 2.4.0 40002",
            "MAINFRAME_WORKER_DAEMON_PORT=40001",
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
        ] {
            assert!(
                env.lines().any(|line| line == expected),
                "{expected}: {env}"
            );
        }
    }
}
