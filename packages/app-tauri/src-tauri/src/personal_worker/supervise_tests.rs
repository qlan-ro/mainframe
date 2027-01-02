//! The real script against a stand-in user manager that runs each unit's ExecStart.

use std::os::unix::fs::PermissionsExt;

use super::*;

const ID: &str = "0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a";

/// `$LINGER` and `$SYSTEMD` decide what this login may do.
/// Only a worker listens, not the shell that is about to become one.
const FAKES: &str = r#"
has_systemd() { [ "$SYSTEMD" = yes ]; }
lingers() { [ "$LINGER" = yes ]; }
loginctl() { :; }
unit_pid() { cat "$HOME/$1.main" 2>/dev/null || say 0; }
user_systemctl() {
  case "$1" in
    enable) mkdir -p "$UNIT_DIR/default.target.wants"; ln -sf "../$2" "$UNIT_DIR/default.target.wants/$2" ;;
    is-enabled) [ -L "$UNIT_DIR/default.target.wants/$2" ] ;;
    restart)
      $(sed -n 's/^ExecStart=//p' "$UNIT_DIR/$2") >/dev/null 2>&1 &
      echo $! > "$HOME/$2.main" ;;
    stop) kill "$(unit_pid "$2")" 2>/dev/null || true; echo 0 > "$HOME/$2.main" ;;
    show) unit_pid "$2" ;;
  esac
}
owns_port() { case "$(readlink "/proc/$1/exe")" in "$ROOT"/releases/*/bin/*) ;; *) return 1 ;; esac; }
listening_inode() { return 1; }
"#;

struct Server {
    home: ScratchHome,
    /// What the login calls its home.
    login: PathBuf,
    root: PathBuf,
}

impl Server {
    /// A project worker whose binaries are copies of `perl`. A `sleep` of uutils needs its own name to run.
    fn new() -> Self {
        let home = ScratchHome::new();
        let root = home.0.join(".mainframe-project-workers").join(ID);
        for dir in ["data", "logs", "run", "home"] {
            std::fs::create_dir_all(root.join(dir)).unwrap();
        }
        let login = home.0.clone();
        let server = Self { home, login, root };
        server.release("2.4.0");
        server
    }

    fn release(&self, version: &str) {
        let release = self.root.join(format!("releases/{version}"));
        std::fs::create_dir_all(release.join("bin")).unwrap();
        for name in ["mainframe-daemon", "mainframe-worker-gateway"] {
            // A copy made here could be open in another test's child, and then would not run.
            let copy = Command::new("cp")
                .arg("/usr/bin/perl")
                .arg(release.join("bin").join(name))
                .status();
            assert!(copy.unwrap().success());
        }
        std::fs::write(release.join(".complete"), "").unwrap();
    }

    fn sh(&self, systemd: &str, linger: &str, call: &str) -> String {
        let (functions, _) = SCRIPT.split_once("\nop=").unwrap();
        // The stand-in needs something to do, which the launchers don't pass.
        let functions = functions.replace("exec env -i'", "exec env -i'; set -- \"$@\" -e 'sleep 300'");
        let output = Command::new("/bin/sh")
            .args(["-c", &format!("{functions}\n{FAKES}\n{call}"), "sh"])
            .args(["project", ID])
            .env_clear()
            .env("HOME", &self.login)
            .env("PATH", "/usr/bin:/bin")
            .env("SYSTEMD", systemd)
            .env("LINGER", linger)
            .output()
            .unwrap();
        let text = String::from_utf8(output.stdout).unwrap();
        text.trim().to_string()
    }

    fn start(&self, systemd: &str, linger: &str, version: &str) -> String {
        let args = "40001 40002 p1 w1 s1 https://cloud.example.com";
        self.sh(
            systemd,
            linger,
            &format!("start_workspace {version} {args}"),
        )
    }

    /// After a reboot the start file can still be writing its pid.
    fn pid(&self, name: &str) -> String {
        let file = self.root.join(format!("run/{name}.pid"));
        eventually(|| {
            let pid = std::fs::read_to_string(&file).unwrap();
            Some(pid.trim().to_string()).filter(|pid| !pid.is_empty())
        })
    }

    /// After a reboot the unit's shell may not have become the worker yet.
    fn release_of(&self, name: &str) -> String {
        let releases = self.root.join("releases");
        let exe = PathBuf::from(format!("/proc/{}/exe", self.pid(name)));
        eventually(|| {
            let exe = exe.read_link().ok()?;
            let version = exe.strip_prefix(&releases).ok()?.iter().next()?;
            Some(version.to_str()?.to_string())
        })
    }

    fn units(&self) -> Vec<String> {
        let dir = self.home.0.join(".config/systemd/user");
        [dir.clone(), dir.join("default.target.wants")]
            .iter()
            .flat_map(|dir| names(dir))
            .filter(|name| name.ends_with(".service"))
            .collect()
    }

    fn kill_all(&self) {
        let kill = r#"for left in $(worker_pids); do kill -9 "$left"; done; sleep 0.2"#;
        self.sh("no", "no", kill);
    }

    /// Kills everything and runs each enabled unit, as a boot would.
    fn reboot(&self) {
        self.kill_all();
        let boot = r#"for unit in "$UNIT_DIR"/default.target.wants/*.service; do
              user_systemctl restart "${unit##*/}"; done; sleep 0.5"#;
        self.sh("yes", "yes", boot);
    }

    fn leftovers(&self) -> Vec<String> {
        let running = self.sh("no", "no", "worker_pids");
        let mut found: Vec<String> = running.lines().map(str::to_string).collect();
        found.extend(names(&self.root.join("run")));
        found.extend(self.units());
        found
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.sh("yes", "yes", "stop_worker");
    }
}

fn eventually<T>(mut look: impl FnMut() -> Option<T>) -> T {
    for _ in 0..100 {
        if let Some(found) = look() {
            return found;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    panic!("it never happened");
}

fn names(dir: &Path) -> Vec<String> {
    let entries = std::fs::read_dir(dir).into_iter().flatten();
    entries
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect()
}

const RUNS: &str = "ok workspace 40001 40002 automatic";

#[test]
fn a_worker_comes_back_after_a_reboot_and_start_finds_it() {
    let server = Server::new();
    assert_eq!(server.start("yes", "yes", "2.4.0"), RUNS);
    assert_eq!(server.units().len(), 4, "{:?}", server.units());
    let pids = || (server.pid("daemon"), server.pid("gateway"));
    let before = pids();

    server.reboot();
    let after = pids();
    assert_ne!(before, after);
    assert_eq!(server.release_of("daemon"), "2.4.0");
    assert_eq!(server.release_of("gateway"), "2.4.0");
    assert_eq!(server.start("yes", "yes", "2.4.0"), RUNS);
    assert_eq!(pids(), after);
}

#[test]
fn an_update_restarts_into_the_new_release_and_never_back_into_an_older_one() {
    let server = Server::new();
    server.release("2.5.0");
    server.start("yes", "yes", "2.4.0");
    server.start("yes", "yes", "2.5.0");
    assert_eq!(server.release_of("daemon"), "2.5.0");
    server.start("yes", "yes", "2.4.0");
    server.reboot();
    assert_eq!(server.release_of("daemon"), "2.5.0");
    assert_eq!(server.release_of("gateway"), "2.5.0");
}

#[test]
fn a_server_that_cannot_restart_the_worker_says_so_and_still_runs_it() {
    for (systemd, expected) in [("no", "unsupported"), ("yes", "needs-linger")] {
        let server = Server::new();
        let reply = server.start(systemd, "no", "2.4.0");
        assert_eq!(reply, format!("ok workspace 40001 40002 {expected}"));
        assert_eq!(server.release_of("daemon"), "2.4.0");
        assert!(server.units().is_empty());
    }
}

#[test]
fn a_running_worker_gets_its_units_once_the_login_may_linger() {
    let server = Server::new();
    server.start("yes", "no", "2.4.0");
    let running = server.pid("daemon");
    assert_eq!(server.start("yes", "yes", "2.4.0"), RUNS);
    assert_eq!(server.pid("daemon"), running);
    server.reboot();
    assert_eq!(server.release_of("gateway"), "2.4.0");
}

#[test]
fn a_stopped_worker_leaves_no_process_unit_or_secret() {
    for (systemd, linger) in [("yes", "yes"), ("yes", "no"), ("no", "no")] {
        let server = Server::new();
        server.start(systemd, linger, "2.4.0");
        for left in ["queue.credential", "daemon.sock"] {
            std::fs::write(server.root.join("run").join(left), "left").unwrap();
        }
        assert!(server.leftovers().len() > 4);
        assert_eq!(server.sh(systemd, linger, "stop_worker"), "ok stopped");
        assert_eq!(
            server.leftovers(),
            Vec::<String>::new(),
            "{systemd} {linger}"
        );
        assert!(server.root.join("data").exists());
    }
}

#[test]
fn the_gateway_key_is_owner_only_and_kept_across_starts() {
    let server = Server::new();
    server.start("yes", "yes", "2.4.0");
    let path = server.root.join("run/gateway.key");
    let key = std::fs::read_to_string(&path).unwrap();
    assert!(key.len() == 64 && key.bytes().all(|b| b.is_ascii_hexdigit()));
    for file in ["gateway.key", "daemon.launch"] {
        let metadata = std::fs::metadata(server.root.join("run").join(file)).unwrap();
        assert_eq!(metadata.permissions().mode() & 0o777, 0o600, "{file}");
    }
    server.start("yes", "yes", "2.4.0");
    assert_eq!(std::fs::read_to_string(&path).unwrap(), key);
}

#[test]
fn the_gateway_key_is_in_no_command_line_environment_log_or_other_file() {
    let server = Server::new();
    server.start("yes", "yes", "2.4.0");
    let run = server.root.join("run");
    let key = std::fs::read_to_string(run.join("gateway.key")).unwrap();
    let mut places: Vec<PathBuf> = Vec::new();
    for name in ["daemon", "gateway"] {
        let process = PathBuf::from(format!("/proc/{}", server.pid(name)));
        places.extend([process.join("cmdline"), process.join("environ")]);
    }
    for dir in [run, server.root.join("logs")] {
        places.extend(names(&dir).iter().map(|name| dir.join(name)));
    }
    let holding: Vec<_> = places
        .iter()
        .filter(|place| String::from_utf8_lossy(&std::fs::read(place).unwrap()).contains(&key))
        .collect();
    assert_eq!(holding, [&server.root.join("run/gateway.key")]);
}

#[path = "supervise_release_tests.rs"]
mod release;
#[path = "supervise_home_tests.rs"]
mod symlinked_home;
