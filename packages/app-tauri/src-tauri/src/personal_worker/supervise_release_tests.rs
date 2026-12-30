//! Which release a start runs once nothing is running, and what its service survives.

use super::*;

#[test]
fn an_older_app_starts_the_newer_release_after_a_reboot_left_nothing_running() {
    let server = Server::new();
    server.release("2.10.0");
    server.start("no", "no", "2.10.0");
    server.kill_all();
    let reply = server.start("no", "no", "2.4.0");
    assert_eq!(reply, "ok workspace 40001 40002 unsupported");
    assert_eq!(server.release_of("daemon"), "2.10.0");
    assert_eq!(server.release_of("gateway"), "2.10.0");
}

#[test]
fn an_older_app_starts_nothing_once_the_newer_release_is_gone() {
    let server = Server::new();
    server.release("2.5.0");
    server.start("no", "no", "2.5.0");
    server.kill_all();
    std::fs::remove_dir_all(server.root.join("releases/2.5.0")).unwrap();
    assert_eq!(server.start("no", "no", "2.4.0"), "fail newer-release");
    assert_eq!(server.sh("no", "no", "worker_pids"), "");
    server.release("2.6.0");
    server.start("no", "no", "2.6.0");
    assert_eq!(server.release_of("daemon"), "2.6.0");
}

#[test]
fn a_build_killed_for_memory_does_not_stop_the_service() {
    let server = Server::new();
    server.start("yes", "yes", "2.4.0");
    for name in ["daemon", "gateway"] {
        let unit = format!(".config/systemd/user/mainframe-project-worker-{ID}-{name}.service");
        let unit = std::fs::read_to_string(server.home.0.join(unit)).unwrap();
        let (_, service) = unit.split_once("[Service]").unwrap();
        let (service, _) = service.split_once("[Install]").unwrap();
        assert!(service.contains("\nOOMPolicy=continue\n"), "{unit}");
    }
}
