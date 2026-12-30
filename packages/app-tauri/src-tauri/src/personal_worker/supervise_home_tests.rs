//! A login whose home folder is a symlink, as on servers that mount homes elsewhere.

use super::*;

fn behind_a_symlink() -> Server {
    let mut server = Server::new();
    server.login = server.home.0.join("login");
    std::os::unix::fs::symlink(&server.home.0, &server.login).unwrap();
    server
}

#[test]
fn a_retried_start_finds_the_worker_and_starts_no_second_one() {
    for (systemd, expected) in [("yes", "automatic"), ("no", "unsupported")] {
        let server = behind_a_symlink();
        let reply = format!("ok workspace 40001 40002 {expected}");
        assert_eq!(server.start(systemd, "yes", "2.4.0"), reply);
        assert_eq!(server.release_of("daemon"), "2.4.0");
        assert_eq!(server.release_of("gateway"), "2.4.0");
        let first = (server.pid("daemon"), server.pid("gateway"));
        assert_eq!(server.start(systemd, "yes", "2.4.0"), reply);
        assert_eq!((server.pid("daemon"), server.pid("gateway")), first);
        let running = server.sh("no", "no", "worker_pids");
        assert_eq!(running.lines().count(), 2, "{running}");
        assert_eq!(server.sh(systemd, "yes", "stop_worker"), "ok stopped");
        assert_eq!(server.leftovers(), Vec::<String>::new());
    }
}

#[test]
fn a_home_that_cannot_be_opened_is_reported() {
    let mut server = Server::new();
    let home = server.login.clone();
    for missing in [home.join("gone"), PathBuf::new()] {
        server.login = missing;
        let reply = server.start("no", "no", "2.4.0");
        assert_eq!(failure_reason(&reply), Some("no-home"), "{reply}");
    }
    server.login = home;
}
