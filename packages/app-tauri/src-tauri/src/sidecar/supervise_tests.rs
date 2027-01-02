use std::io::{Read, Write};
use std::os::unix::fs::PermissionsExt;

use super::*;
use crate::daemon_place::tests::{has_secret, Home};

/// A daemon that dies with exit code 7 on its first `deaths` runs.
fn dying_daemon(deaths: u32, daemon_port: u16) -> DaemonHandle {
    dying_daemon_in(HashMap::new(), deaths, daemon_port)
}

fn dying_daemon_in(
    shell_env: HashMap<String, String>,
    deaths: u32,
    daemon_port: u16,
) -> DaemonHandle {
    daemon_exiting(7, shell_env, deaths, daemon_port)
}

fn daemon_exiting(
    code: i32,
    mut shell_env: HashMap<String, String>,
    deaths: u32,
    daemon_port: u16,
) -> DaemonHandle {
    let name = format!("mf-supervise-{deaths}-{daemon_port}-{}", std::process::id());
    let dir = std::env::temp_dir().join(name);
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let daemon_bin = dir.join("daemon");
    shell_env
        .entry("HOME".to_string())
        .or_insert_with(|| dir.to_string_lossy().into_owned());
    let script = format!(
        "#!/bin/sh\ncd \"$(dirname \"$0\")\"\necho run >> runs\n\
         [ $(wc -l < runs) -gt {deaths} ] && exec sleep 100\nexit {code}\n"
    );
    std::fs::write(&daemon_bin, script).unwrap();
    std::fs::set_permissions(&daemon_bin, std::fs::Permissions::from_mode(0o755)).unwrap();
    spawn_daemon(SidecarConfig {
        program: DaemonProgram { daemon_bin },
        shell_env,
        shell_env_resolved: false,
        daemon_port,
        data_dir: None,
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
    let runs = std::env::temp_dir().join(format!(
        "mf-supervise-99-{port}-{}/runs",
        std::process::id()
    ));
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

fn login_shell_env(home: &Home) -> HashMap<String, String> {
    let root = home.root.to_string_lossy().into_owned();
    let secret = "from-the-profile".to_string();
    HashMap::from([
        ("HOME".to_string(), root),
        ("AUTH_TOKEN_SECRET".to_string(), secret),
    ])
}

#[test]
fn the_app_uses_the_folder_and_the_secret_the_daemon_was_started_with() {
    let home = Home::with_config(r#"{"dataDir":"{data}","authSecret":"configured"}"#);
    let handle = dying_daemon_in(login_shell_env(&home), 0, 1);
    let place = handle.place().unwrap();
    assert_eq!(place.data_dir, home.data_dir);
    assert!(
        has_secret(&place, "from-the-profile"),
        "not the profile's secret"
    );

    home.configure("{}");
    assert_eq!(handle.place().unwrap().data_dir, home.data_dir);
    handle.stop();
}

#[test]
fn a_restarted_daemon_is_followed_to_the_folder_it_now_uses() {
    let home = Home::with_config(r#"{"dataDir":"{data}"}"#);
    let handle = dying_daemon_in(login_shell_env(&home), 1, 2);
    assert_eq!(handle.place().unwrap().data_dir, home.data_dir);
    home.configure("{}");
    handle.supervise(Duration::from_millis(1));

    wait_until("the app still uses the old folder", || {
        handle.place().unwrap().data_dir == home.config_dir
    });
    handle.stop();
}

#[test]
fn a_secret_the_daemon_made_holds_when_the_file_is_edited_before_anyone_asks() {
    let home = Home::with_config("{}");
    let mut shell_env = login_shell_env(&home);
    shell_env.insert("AUTH_TOKEN_SECRET".to_string(), String::new());
    let handle = dying_daemon_in(shell_env, 0, 3);
    handle.supervise(Duration::from_millis(1));
    home.configure(r#"{"authSecret":"made"}"#);
    std::thread::sleep(POLL * 6);
    home.configure(r#"{"authSecret":"edited"}"#);
    assert!(
        has_secret(&handle.place().unwrap(), "made"),
        "the edited one"
    );
    handle.stop();
}

#[test]
fn a_data_folder_in_use_is_reported_with_its_holder() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    let home = Home::with_config(r#"{"dataDir":"{data}"}"#);
    let holder = "mainframe-daemon (process 7, port 31500)";
    std::fs::write(home.data_dir.join("daemon.lock"), holder).unwrap();
    let handle = daemon_exiting(3, login_shell_env(&home), 98, port);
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
