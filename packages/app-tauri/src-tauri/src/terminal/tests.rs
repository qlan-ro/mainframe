use super::*;
use std::sync::mpsc::channel;
use std::time::{Duration, Instant};

/// A login shell can take seconds to start while other builds run.
const SHELL_WAIT: Duration = Duration::from_secs(30);

#[test]
fn validate_cwd_rejects_non_directory() {
    let f = std::env::current_exe().unwrap();
    assert!(validate_cwd(f.to_str().unwrap()).is_err());
}

#[test]
fn validate_cwd_accepts_directory() {
    let d = std::env::temp_dir();
    assert!(validate_cwd(d.to_str().unwrap()).is_ok());
}

#[test]
fn validate_cwd_rejects_missing_path() {
    assert!(validate_cwd("/no/such/dir/xyzzy-12345").is_err());
}

/// Killing a session terminates its reader thread (on_exit fires) and makes
/// the session unreachable (a subsequent write errors). Asserts the
/// load-bearing kill→EOF mechanism, not just map emptiness.
#[test]
fn manager_kill_fires_exit_and_makes_session_unwritable() {
    let mgr = TerminalManager::new(test_env());
    let (etx, erx) = channel::<Option<i32>>();
    let dir = std::env::temp_dir();
    mgr.spawn("t1", dir.to_str().unwrap(), 80, 24,
        move |_bytes| {},
        move |code| { let _ = etx.send(code); }).unwrap();
    assert!(mgr.write("t1", "true\n").is_ok());

    mgr.kill("t1");

    assert!(
        erx.recv_timeout(SHELL_WAIT).is_ok(),
        "on_exit did not fire after kill — reader thread leaked",
    );
    assert!(mgr.write("t1", "x").is_err());
    assert_eq!(mgr.count(), 0);
}

/// kill_all terminates every reader thread (each on_exit fires) and empties
/// the map.
#[test]
fn kill_all_fires_every_exit_and_clears() {
    let mgr = TerminalManager::new(test_env());
    let dir = std::env::temp_dir();
    let mut exit_rxs = Vec::new();
    for id in ["a", "b"] {
        let (etx, erx) = channel::<Option<i32>>();
        mgr.spawn(id, dir.to_str().unwrap(), 80, 24, |_| {}, move |c| { let _ = etx.send(c); }).unwrap();
        exit_rxs.push(erx);
    }
    assert_eq!(mgr.count(), 2);

    mgr.kill_all();

    for erx in &exit_rxs {
        assert!(
            erx.recv_timeout(SHELL_WAIT).is_ok(),
            "an on_exit did not fire after kill_all — a reader thread leaked",
        );
    }
    assert!(mgr.write("a", "x").is_err());
    assert!(mgr.write("b", "x").is_err());
    assert_eq!(mgr.count(), 0);
}

/// A child that exits immediately on its own (no kill) must NOT leave a
/// permanently-dead, still-counted entry — the reader-vs-insert race (C3).
#[test]
fn self_exiting_child_is_reaped_not_left_dead() {
    let mgr = TerminalManager::new(test_env());
    let (etx, erx) = channel::<Option<i32>>();
    let dir = std::env::temp_dir();
    mgr.spawn("z", dir.to_str().unwrap(), 80, 24, |_| {}, move |c| { let _ = etx.send(c); }).unwrap();
    let _ = mgr.write("z", "exit\n");
    assert!(erx.recv_timeout(SHELL_WAIT).is_ok(), "self-exit never signalled");
    let deadline = Instant::now() + Duration::from_secs(2);
    while mgr.count() != 0 && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(20));
    }
    assert_eq!(mgr.count(), 0, "self-exited child left a dead entry");
}

#[test]
fn reader_forwards_output_then_signals_exit() {
    let mgr = TerminalManager::new(test_env());
    let (dtx, drx) = channel::<Vec<u8>>();
    let (etx, erx) = channel::<Option<i32>>();
    let dir = std::env::temp_dir();
    mgr.spawn("echo1", dir.to_str().unwrap(), 80, 24,
        move |b| { let _ = dtx.send(b); },
        move |c| { let _ = etx.send(c); }).unwrap();
    mgr.write("echo1", "printf MARKER; exit\n").unwrap();
    let mut acc = Vec::new();
    let deadline = Instant::now() + SHELL_WAIT;
    while Instant::now() < deadline {
        if let Ok(chunk) = drx.recv_timeout(Duration::from_millis(200)) {
            acc.extend_from_slice(&chunk);
            if String::from_utf8_lossy(&acc).contains("MARKER") { break; }
        }
    }
    assert!(String::from_utf8_lossy(&acc).contains("MARKER"), "no MARKER in {:?}", String::from_utf8_lossy(&acc));
    assert!(erx.recv_timeout(SHELL_WAIT).is_ok());
}

/// validate_cwd now returns the canonicalized PathBuf, not just ().
/// --- Canonicalization tests ---

/// Accepting a real directory returns its canonical PathBuf.
#[test]
fn validate_cwd_returns_canonical_path_for_real_dir() {
    let d = std::env::temp_dir();
    let canonical = std::fs::canonicalize(&d).unwrap();
    let result = validate_cwd(d.to_str().unwrap());
    assert!(result.is_ok(), "expected Ok for real dir, got {:?}", result.err());
    assert_eq!(result.unwrap(), canonical);
}

/// A symlink pointing at a real directory resolves and is accepted;
/// the returned path is the target (canonical), not the symlink itself.
#[test]
#[cfg(unix)]
fn validate_cwd_accepts_symlink_to_dir_and_resolves_it() {
    let base = std::env::temp_dir().join(format!("mf_symlink_test_{}", std::process::id()));
    std::fs::create_dir_all(&base).unwrap();
    let target = base.join("real_dir");
    std::fs::create_dir_all(&target).unwrap();
    let link = base.join("link_to_dir");
    // Clean up any leftover from a previous run.
    let _ = std::fs::remove_file(&link);
    std::os::unix::fs::symlink(&target, &link).unwrap();

    let result = validate_cwd(link.to_str().unwrap());

    // Capture the canonical path of the target BEFORE cleanup so it is still resolvable.
    let canonical = std::fs::canonicalize(&target).unwrap_or_else(|_| target.clone());

    // Cleanup after capturing the canonical path.
    let _ = std::fs::remove_dir_all(&base);

    assert!(result.is_ok(), "expected symlink to dir to be accepted, got {:?}", result.err());
    assert_eq!(result.unwrap(), canonical);
}

/// A path containing `..` components is resolved to the canonical form.
#[test]
fn validate_cwd_resolves_dotdot_components() {
    let tmp = std::env::temp_dir();
    // Build a path like /tmp/subdir/../ which exists but isn't normalized.
    let sub = tmp.join("mf_dotdot_test");
    std::fs::create_dir_all(&sub).unwrap();
    let dotdot_path = format!("{}/mf_dotdot_test/..", tmp.to_str().unwrap());
    let result = validate_cwd(&dotdot_path);
    let _ = std::fs::remove_dir_all(&sub);

    assert!(result.is_ok(), "expected dotdot path to be accepted, got {:?}", result.err());
    let canonical_tmp = std::fs::canonicalize(&tmp).unwrap();
    assert_eq!(result.unwrap(), canonical_tmp);
}

fn test_env() -> HashMap<String, String> {
    let mut e = HashMap::new();
    e.insert("SHELL".to_string(), "/bin/zsh".to_string());
    if let Ok(p) = std::env::var("PATH") { e.insert("PATH".to_string(), p); }
    e
}

/// The shell env holds only what the login shell adds, so it usually has no
/// `SHELL`; a terminal then uses the app's login shell, not a hard-coded zsh.
#[cfg(unix)]
#[test]
fn resolve_shell_falls_back_to_the_login_shell() {
    assert_eq!(resolve_shell(&HashMap::new()), crate::shell_env::login_shell());
    let mut env = HashMap::new();
    env.insert("SHELL".to_string(), "/opt/homebrew/bin/fish".to_string());
    assert_eq!(resolve_shell(&env), "/opt/homebrew/bin/fish");
}

/// A sign-in terminal runs exactly the caller's argv, not the login shell.
#[test]
fn spawn_program_runs_the_given_argv_and_rejects_an_empty_one() {
    let mgr = TerminalManager::new(test_env());
    let (dtx, drx) = channel::<Vec<u8>>();
    let (etx, erx) = channel::<Option<i32>>();
    let argv = ["/bin/echo".to_string(), "fixed-sign-in".to_string()];
    mgr.spawn_program("p1", &argv, 80, 24,
        move |bytes| { let _ = dtx.send(bytes); },
        move |code| { let _ = etx.send(code); }).unwrap();

    assert!(erx.recv_timeout(SHELL_WAIT).is_ok());
    let output: Vec<u8> = drx.try_iter().flatten().collect();
    assert!(String::from_utf8_lossy(&output).contains("fixed-sign-in"));
    assert!(mgr.spawn_program("p2", &[], 80, 24, |_| {}, |_| {}).is_err());
}

/// A program that reads no input fills the PTY's input queue. The app's calls
/// must return anyway, and closing the terminal must still end the program.
#[cfg(unix)]
#[test]
fn a_large_paste_into_a_program_that_reads_nothing_blocks_no_call() {
    let mgr = std::sync::Arc::new(TerminalManager::new(test_env()));
    let (etx, erx) = channel::<Option<i32>>();
    let argv = ["/bin/sleep".to_string(), "600".to_string()];
    mgr.spawn_program("busy", &argv, 80, 24, |_| {}, move |code| { let _ = etx.send(code); }).unwrap();

    let (dtx, drx) = channel::<()>();
    let caller = std::sync::Arc::clone(&mgr);
    std::thread::spawn(move || {
        caller.write("busy", &"a pasted line\n".repeat(10_000)).unwrap();
        caller.resize("busy", 100, 30).unwrap();
        caller.kill("busy");
        let _ = dtx.send(());
    });

    assert!(drx.recv_timeout(Duration::from_secs(5)).is_ok(), "a call waited for the program to read");
    assert!(erx.recv_timeout(SHELL_WAIT).is_ok(), "closing the terminal did not end the program");
}

/// Runs `argv` in a terminal over `env` and returns what it printed.
#[cfg(unix)]
fn output_of(env: HashMap<String, String>, argv: &[&str]) -> String {
    let mgr = TerminalManager::new(env);
    let (dtx, drx) = channel::<Vec<u8>>();
    let (etx, erx) = channel::<Option<i32>>();
    let argv: Vec<String> = argv.iter().map(|arg| arg.to_string()).collect();
    mgr.spawn_program("output", &argv, 80, 24,
        move |bytes| { let _ = dtx.send(bytes); },
        move |code| { let _ = etx.send(code); }).unwrap();
    assert!(erx.recv_timeout(SHELL_WAIT).is_ok(), "{argv:?} did not exit");
    let output: Vec<u8> = drx.try_iter().flatten().collect();
    String::from_utf8_lossy(&output).trim().to_string()
}

/// An app opened from the Dock inherits no locale, and programs then read
/// accented letters as single bytes. A locale the user did set stays.
#[cfg(target_os = "macos")]
#[test]
fn a_terminal_uses_utf8_unless_the_user_chose_a_locale() {
    for (chosen, charmap) in [
        (None, "UTF-8"),
        (Some(("LANG", "fr_FR.ISO8859-1")), "ISO8859-1"),
        (Some(("LC_ALL", "C")), "US-ASCII"),
    ] {
        let mut env = test_env();
        for key in ["LC_ALL", "LC_CTYPE", "LANG"] {
            env.insert(key.to_string(), String::new());
        }
        if let Some((key, value)) = chosen {
            env.insert(key.to_string(), value.to_string());
        }
        assert_eq!(output_of(env, &["/usr/bin/locale", "charmap"]), charmap, "chosen: {chosen:?}");
    }
}

/// oh-my-zsh's dotenv plugin asks before it loads a project's `.env`, unless
/// this variable is "false". Only the user may answer that question.
#[cfg(unix)]
#[test]
fn a_terminal_leaves_the_dotenv_question_to_the_user() {
    let script = r#"printf %s "${ZSH_DOTENV_PROMPT-unset}""#;
    let inherited = std::env::var("ZSH_DOTENV_PROMPT").unwrap_or_else(|_| "unset".to_string());
    assert_eq!(output_of(test_env(), &["/bin/sh", "-c", script]), inherited);

    let mut env = test_env();
    env.insert("ZSH_DOTENV_PROMPT".to_string(), "true".to_string());
    assert_eq!(output_of(env, &["/bin/sh", "-c", script]), "true");
}
