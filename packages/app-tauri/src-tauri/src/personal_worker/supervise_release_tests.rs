//! Which release a start runs once nothing is running.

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
