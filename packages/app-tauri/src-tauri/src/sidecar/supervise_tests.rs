use std::io::{Read, Write};
use std::os::unix::fs::PermissionsExt;

use super::*;

/// A daemon that dies with exit code 7 on its first `deaths` runs.
fn dying_daemon(deaths: u32, daemon_port: u16) -> DaemonHandle {
    daemon_exiting(7, deaths, daemon_port)
}

fn daemon_exiting(code: i32, deaths: u32, daemon_port: u16) -> DaemonHandle {
    let name = format!("mf-supervise-{deaths}-{}", std::process::id());
    let dir = std::env::temp_dir().join(name);
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let daemon_bin = dir.join("daemon");
    let script = format!(
        "#!/bin/sh\ncd \"$(dirname \"$0\")\"\necho run >> runs\n\
         [ $(wc -l < runs) -gt {deaths} ] && exec sleep 100\nexit {code}\n"
    );
    std::fs::write(&daemon_bin, script).unwrap();
    std::fs::set_permissions(&daemon_bin, std::fs::Permissions::from_mode(0o755)).unwrap();
    spawn_daemon(SidecarConfig {
        program: DaemonProgram { daemon_bin },
        shell_env: HashMap::new(),
        shell_env_resolved: false,
        daemon_port,
        data_dir: Some(dir),
    })
    .unwrap()
}

fn wait_until(what: &str, done: impl Fn() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(20);
    while !done() {
        assert!(Instant::now() < deadline, "{what}");
        std::thread::sleep(Duration::from_millis(10));
    }
}

#[test]
fn a_daemon_that_dies_is_started_again() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    let handle = dying_daemon(1, port);
    let first = handle.pid();
    handle.supervise(Duration::from_millis(1));

    wait_until("no other daemon was started", || {
        handle.pid().is_some_and(|pid| Some(pid) != first)
    });
    assert_eq!(
        handle.failure().as_deref(),
        Some("Mainframe’s worker stopped unexpectedly. Starting it again.")
    );
    let [first, second] = [first, handle.pid()].map(Option::unwrap);
    assert!(handle.owns(second));
    assert!(!handle.owns(first), "a process that is not its daemon");
    handle.stop();
    assert_eq!(handle.pid(), None);
    assert!(!handle.owns(second));
}

#[test]
fn a_taken_port_is_named_and_quitting_prevents_the_restart() {
    let holder = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = holder.local_addr().unwrap().port();
    let handle = dying_daemon(99, port);
    let first_delay = Duration::from_secs(1);
    handle.supervise(first_delay);

    wait_until("the death went unnoticed", || handle.failure().is_some());
    assert_eq!(
        handle.failure(),
        Some(format!(
            "Another program is using port {port}. Mainframe starts once that port is free."
        ))
    );
    handle.stop();
    std::thread::sleep(first_delay + POLL * 2);
    let runs = std::env::temp_dir().join(format!("mf-supervise-99-{}/runs", std::process::id()));
    assert_eq!(std::fs::read_to_string(runs).unwrap(), "run\n");
}

#[test]
fn a_running_daemon_that_does_not_hold_the_port_is_not_the_one_that_answers() {
    let holder = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = holder.local_addr().unwrap().port();
    let handle = dying_daemon(0, port);
    let own = handle.pid().unwrap();
    let server = std::thread::spawn(move || {
        for pid in [own + 1, own] {
            let (mut stream, _) = holder.accept().unwrap();
            assert_ne!(stream.read(&mut [0; 1024]).unwrap(), 0);
            let body = format!("{{\"pid\":{pid}}}");
            let length = body.len();
            let head = format!("HTTP/1.1 200 OK\r\ncontent-length: {length}\r\n");
            let answer = format!("{head}connection: close\r\n\r\n{body}");
            stream.write_all(answer.as_bytes()).unwrap();
        }
    });
    assert!(!handle.answers_on(port), "another daemon holds the port");
    assert!(handle.answers_on(port));
    server.join().unwrap();
    handle.stop();
    assert!(!handle.answers_on(port));
}

#[test]
fn a_data_folder_in_use_is_reported_with_its_holder() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    let handle = daemon_exiting(3, 98, port);
    let dir = std::env::temp_dir().join(format!("mf-supervise-98-{}", std::process::id()));
    std::fs::write(dir.join("daemon.lock"), "mainframe-daemon (process 7, port 31500)").unwrap();
    handle.supervise(Duration::from_secs(1));

    wait_until("the exit went unnoticed", || handle.failure().is_some());
    handle.stop();
    assert_eq!(
        handle.failure().as_deref(),
        Some(
            "mainframe-daemon (process 7, port 31500) already works with this data. Mainframe starts once that copy is closed."
        )
    );
}
