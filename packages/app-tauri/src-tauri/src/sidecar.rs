/// Rust daemon sidecar supervision.
///
/// Mirrors `packages/app-electron/src/main/index.ts:startDaemon()`.
/// Retains the daemon child handle for explicit shutdown on app exit.
/// The login-shell env is merged over the process env before spawn, then
/// app-owned daemon settings are reapplied.
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use crate::daemon_place::DaemonPlace;

// LSP shutdown can take 3s for its reply, 2s for exit, and two 2s signal waits.
const DAEMON_STOP_GRACE: Duration = Duration::from_secs(10);
const DAEMON_STOP_POLL: Duration = Duration::from_millis(50);
const HEALTH_TIMEOUT: Duration = Duration::from_millis(1_500);

/// A real sidecar binary (the Rust `mainframe-daemon`) is several MB; this
/// floor rejects the zero-byte `binaries/mainframe-daemon-<triple>` scaffold
/// placeholders that may sit next to the exe in a dev build (spawning a
/// zero-byte file would fail at runtime).
const MIN_SIDECAR_BIN_BYTES: u64 = 1024;

/// Tells the daemon its env is the resolved login-shell env, so it skips its own
/// `$SHELL -lic` PATH probe. A launch argument, not an env var, so the daemon's
/// children (git hooks, agent CLIs, launch processes) never inherit it. Mirrors
/// `mainframe_runtime::spawn_env::SHELL_ENV_RESOLVED_ARG` (a separate Cargo
/// workspace, so the literal is repeated here; both sides pin it in a test).
const SHELL_ENV_RESOLVED_ARG: &str = "--shell-env-resolved";

/// Mirrors `mainframe_runtime::logging::QUIET_STDOUT_ARG`. A `NODE_ENV` here would
/// put every command the agents run into production mode.
const QUIET_STDOUT_ARG: &str = "--quiet-stdout";

pub struct DaemonHandle {
    child: Arc<Mutex<OwnedChild>>,
    /// What to start again when the daemon dies. An external daemon has none.
    config: Option<Arc<SidecarConfig>>,
}

#[derive(Default)]
struct OwnedChild {
    process: Option<Child>,
    /// What the last one was started with.
    place: Option<Arc<DaemonPlace>>,
    stopping: bool,
    kill_sent: bool,
    failure: Option<String>,
}

impl OwnedChild {
    fn started(&mut self, process: Child, place: DaemonPlace) {
        let place = match &self.place {
            Some(earlier) => place.following(earlier),
            None => place,
        };
        self.process = Some(process);
        self.place = Some(Arc::new(place));
    }
}

impl DaemonHandle {
    /// A no-op handle for when the daemon is EXTERNAL (started by the user / a
    /// separate process, not spawned by us — `MAINFRAME_EXTERNAL_DAEMON`). Holds
    /// no child, so `stop()` is a no-op and `pid()` is `None`.
    pub fn external() -> Self {
        Self::new(None)
    }

    fn new(process: Option<Child>) -> Self {
        Self {
            child: Arc::new(Mutex::new(OwnedChild {
                process,
                ..OwnedChild::default()
            })),
            config: None,
        }
    }

    pub fn stop(&self) {
        match stop_child(&self.child, DAEMON_STOP_GRACE, DAEMON_STOP_POLL) {
            Ok(Some(status)) => tracing::info!(%status, "daemon sidecar stopped"),
            Ok(None) => {}
            Err(e) => tracing::warn!(err = %e, "daemon sidecar stop failed"),
        }
    }

    pub fn kill_now(&self) {
        if let Err(error) = shutdown::kill_child(&self.child) {
            tracing::warn!(%error, "emergency daemon sidecar kill failed");
        }
    }

    /// Why the daemon last went down. `None` once it runs steadily.
    pub fn failure(&self) -> Option<String> {
        self.child
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .failure
            .clone()
    }

    pub fn pid(&self) -> Option<u32> {
        self.child
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .process
            .as_ref()
            .map(|c| c.id())
    }

    /// What the daemon was started with. Unknown for an external one.
    pub fn place(&self) -> Option<Arc<DaemonPlace>> {
        self.child
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .place
            .clone()
    }

    /// Whether `pid` is this daemon. An external one can be any process.
    pub fn owns(&self, pid: u32) -> bool {
        self.config.is_none() || self.pid() == Some(pid)
    }

    /// Whether this daemon is the one that answers on `port`. A new one runs for a moment
    /// before it finds the port taken, so a running process alone proves nothing.
    pub fn answers_on(&self, port: u16) -> bool {
        self.config.is_none() || self.pid().is_some_and(|own| pid_on(port) == Some(own))
    }
}

/// The id of the process that answers `/health` on `port`.
fn pid_on(port: u16) -> Option<u32> {
    let agent = ureq::Agent::config_builder()
        .max_redirects(0)
        .timeout_global(Some(HEALTH_TIMEOUT))
        .proxy(None)
        .build()
        .new_agent();
    let url = format!("http://127.0.0.1:{port}/health");
    let body = agent.get(&url).call().ok()?.body_mut().read_to_vec().ok()?;
    let health: serde_json::Value = serde_json::from_slice(&body).ok()?;
    health.get("pid")?.as_u64()?.try_into().ok()
}

/// The daemon program to spawn: the Rust `mainframe-daemon` binary, run directly.
pub struct DaemonProgram {
    /// Absolute path to the `mainframe-daemon` executable.
    pub daemon_bin: PathBuf,
}

pub struct SidecarConfig {
    /// The implementation-specific program to spawn.
    pub program: DaemonProgram,
    /// What the login shell adds to the app's env, chosen by
    /// `env_boot::EnvBoot::daemon_env` (cached, freshly captured, or the
    /// fallback). Overlaid on the inherited process env.
    /// Becomes the daemon's own env, so the daemon AND its adapter children
    /// (claude/codex) inherit the resolved PATH — closing the packaged-app
    /// "bare PATH → CLI ENOENT" gap for both impls.
    pub shell_env: HashMap<String, String>,
    /// `shell_env` is a real login-shell capture (cached or fresh), not the
    /// fallback: the daemon may use its PATH instead of probing the shell.
    pub shell_env_resolved: bool,
    /// Daemon HTTP/WS port.
    pub daemon_port: u16,
    /// Optional data dir override.
    pub data_dir: Option<PathBuf>,
}

/// Spawn the daemon sidecar. Returns a handle used to stop it on app exit.
pub fn spawn_daemon(config: SidecarConfig) -> Result<DaemonHandle, String> {
    let (child, place) = spawn_child(&config)?;
    let handle = DaemonHandle {
        config: Some(Arc::new(config)),
        ..DaemonHandle::new(None)
    };
    handle
        .child
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .started(child, place);
    Ok(handle)
}

fn spawn_child(config: &SidecarConfig) -> Result<(Child, DaemonPlace), String> {
    let mut cmd = Command::new(&config.program.daemon_bin);

    cmd.stdin(Stdio::null());
    cmd.stdout(Stdio::inherit());
    cmd.stderr(Stdio::inherit());

    env::apply(&mut cmd, config);

    #[cfg(unix)]
    configure_parent_watch(&mut cmd);
    configure_launch_args(&mut cmd, config.shell_env_resolved);

    tracing::info!(
        program = %config.program.daemon_bin.display(),
        port = config.daemon_port,
        path_entries = config.shell_env.get("PATH").map_or(0, |p| p.split(':').count()),
        shell_env_resolved = config.shell_env_resolved,
        "spawning daemon sidecar"
    );

    let place = DaemonPlace::resolve(|key| env::value_for(&cmd, key));
    let child = cmd
        .spawn()
        .map_err(|e| format!("failed to spawn daemon: {e}"))?;

    tracing::info!(daemon_pid = child.id(), "daemon sidecar started");

    Ok((child, place))
}

#[cfg(unix)]
fn configure_parent_watch(cmd: &mut Command) {
    cmd.env_remove("MAINFRAME_SIDECAR_PARENT_PID");
    cmd.arg(format!("--sidecar-parent-pid={}", std::process::id()));
}

fn configure_launch_args(cmd: &mut Command, shell_env_resolved: bool) {
    cmd.arg(QUIET_STDOUT_ARG);
    if shell_env_resolved {
        cmd.arg(SHELL_ENV_RESOLVED_ARG);
    }
}

/// Prefer the bundled Rust `mainframe-daemon` binary in a packaged build.
///
/// Tauri's `externalBin` ("binaries/mainframe-daemon") places the matching-triple
/// binary next to the app executable (`mainframe-daemon` once the bundle strips
/// the triple, or `mainframe-daemon-<triple>` in some layouts). Returns `None`
/// when no such binary sits next to the exe, so the caller falls back to the
/// env override / dev monorepo path.
pub fn find_bundled_rust_daemon() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    find_bundled_binary_in(exe.parent()?, "mainframe-daemon")
}

/// Locate a bundled sidecar binary named `stem` (or `stem-<triple>`) in `dir`,
/// rejecting zero-byte placeholders.
///
/// The exact base name is checked first (Tauri strips the triple in the
/// assembled bundle), then the triple-suffixed siblings that may sit next to a
/// dev binary.
fn find_bundled_binary_in(dir: &Path, stem: &str) -> Option<PathBuf> {
    let runnable = |p: &Path| -> bool {
        std::fs::metadata(p).is_ok_and(|m| m.is_file() && m.len() >= MIN_SIDECAR_BIN_BYTES)
    };
    for name in [stem.to_string(), format!("{stem}.exe")] {
        let candidate = dir.join(&name);
        if runnable(&candidate) {
            tracing::info!(binary = %candidate.display(), stem, "using bundled sidecar binary");
            return Some(candidate);
        }
    }
    let prefix = format!("{stem}-");
    let entries = std::fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with(&prefix) && runnable(&entry.path()) {
            tracing::info!(binary = %entry.path().display(), stem, "using bundled sidecar binary (triple)");
            return Some(entry.path());
        }
    }
    None
}

mod env;
mod shutdown;
use shutdown::stop_child;
mod supervise;

#[cfg(test)]
mod tests;

#[cfg(test)]
#[path = "sidecar_poison_tests.rs"]
mod poison_tests;
