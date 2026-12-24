mod reader;
mod writer;

use std::collections::HashMap;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::sync::Mutex;

use portable_pty::{native_pty_system, CommandBuilder, PtySize};
use serde::Serialize;
use tauri::{ipc::{Channel, InvokeResponseBody}, State};

use crate::env_boot::SharedEnv;

/// Sent on the typed exit channel when the child process ends.
#[derive(Serialize, Clone)]
pub struct ExitEvent {
    pub code: Option<i32>,
}

struct Session {
    master: Box<dyn portable_pty::MasterPty + Send>,
    input: Sender<String>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
}

/// Owns every live PTY. Registered in Tauri-managed state.
///
/// The reader thread never touches `sessions` (C3). When its cloned reader hits
/// EOF it reports the id on `reap_tx`; the manager drains `reap_rx` on every
/// lock-taking method and removes any self-reported-dead sessions. This makes
/// lifecycle deterministic regardless of insert-vs-EOF timing.
pub struct TerminalManager {
    sessions: Mutex<HashMap<String, Session>>,
    /// What the login shell adds to the app's env, overlaid on the inherited
    /// process env at each spawn so a refreshed capture applies to new terminals.
    shell_env: SharedEnv,
    reap_tx: Sender<String>,
    reap_rx: Mutex<Receiver<String>>,
}

/// Canonicalize `cwd` and verify it is an existing directory.
///
/// Resolves symlinks and `..` components so the caller always spawns in
/// the real filesystem location. Returns `Err` if the path does not exist,
/// is not resolvable, or is not a directory.
pub fn validate_cwd(cwd: &str) -> Result<std::path::PathBuf, String> {
    let canonical = std::fs::canonicalize(cwd)
        .map_err(|_| format!("invalid terminal cwd: {cwd}"))?;
    if !canonical.is_dir() {
        return Err(format!("not a directory: {cwd}"));
    }
    Ok(canonical)
}

/// The shell to run: `SHELL` from the shell env (rarely set, since it holds only
/// what the login shell adds), else the process `$SHELL`, else `/bin/zsh`.
fn resolve_shell(env: &HashMap<String, String>) -> String {
    if cfg!(windows) {
        return "powershell.exe".to_string();
    }
    env.get("SHELL")
        .cloned()
        .unwrap_or_else(crate::shell_env::login_shell)
}

/// launchd starts apps without a locale, so set one as Apple's Terminal does.
fn ensure_utf8_locale(cmd: &mut CommandBuilder) {
    let has_locale = ["LC_ALL", "LC_CTYPE", "LANG"]
        .iter()
        .any(|key| cmd.get_env(key).is_some_and(|value| !value.is_empty()));
    if cfg!(target_os = "macos") && !has_locale {
        cmd.env("LANG", "en_US.UTF-8");
    }
}

impl TerminalManager {
    pub fn new(shell_env: impl Into<SharedEnv>) -> Self {
        let (reap_tx, reap_rx) = channel();
        Self {
            sessions: Mutex::new(HashMap::new()),
            shell_env: shell_env.into(),
            reap_tx,
            reap_rx: Mutex::new(reap_rx),
        }
    }

    fn lock_sessions(&self) -> std::sync::MutexGuard<'_, HashMap<String, Session>> {
        self.sessions.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Remove any sessions whose reader thread has reported EOF (self-reaped).
    /// Called by every lock-taking method so a self-exited child never lingers.
    fn drain_reaped(&self) {
        let rx = self.reap_rx.lock().unwrap_or_else(|e| e.into_inner());
        let dead: Vec<String> = rx.try_iter().collect();
        if dead.is_empty() {
            return;
        }
        drop(rx); // release the reap_rx lock before taking sessions lock
        let mut sessions = self.lock_sessions();
        for id in dead {
            sessions.remove(&id);
        }
    }

    pub fn count(&self) -> usize {
        self.drain_reaped();
        self.lock_sessions().len()
    }

    /// Spawn a shell, register the session, then start the reader thread.
    /// `on_data` is called with each chunk of PTY output; `on_exit` once on EOF.
    ///
    /// Order matters (C3): the session is inserted into the map BEFORE the reader
    /// thread starts, and the reader thread NEVER locks the map.
    pub fn spawn<D, E>(
        &self,
        id: &str,
        cwd: &str,
        cols: u16,
        rows: u16,
        on_data: D,
        on_exit: E,
    ) -> Result<(), String>
    where
        D: Fn(Vec<u8>) + Send + 'static,
        E: Fn(Option<i32>) + Send + 'static,
    {
        let canonical_cwd = validate_cwd(cwd)?;
        let shell_env = self.shell_env.snapshot();
        let mut cmd = CommandBuilder::new(resolve_shell(&shell_env));
        cmd.cwd(&canonical_cwd);
        self.start(id, cmd, cols, rows, on_data, on_exit)
    }

    /// Runs a fixed `argv` instead of the shell, with the same env overlay.
    /// Callers own the argument list; nothing here comes from the renderer.
    pub fn spawn_program<D, E>(
        &self,
        id: &str,
        argv: &[String],
        cols: u16,
        rows: u16,
        on_data: D,
        on_exit: E,
    ) -> Result<(), String>
    where
        D: Fn(Vec<u8>) + Send + 'static,
        E: Fn(Option<i32>) + Send + 'static,
    {
        let (program, args) = argv.split_first().ok_or("empty command")?;
        let mut cmd = CommandBuilder::new(program);
        cmd.args(args);
        if let Some(home) = std::env::var_os("HOME") {
            cmd.cwd(home);
        }
        self.start(id, cmd, cols, rows, on_data, on_exit)
    }

    fn start<D, E>(
        &self,
        id: &str,
        mut cmd: CommandBuilder,
        cols: u16,
        rows: u16,
        on_data: D,
        on_exit: E,
    ) -> Result<(), String>
    where
        D: Fn(Vec<u8>) + Send + 'static,
        E: Fn(Option<i32>) + Send + 'static,
    {
        self.drain_reaped();
        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize { rows, cols, pixel_width: 0, pixel_height: 0 })
            .map_err(|e| format!("openpty failed: {e}"))?;

        for (k, v) in &self.shell_env.snapshot() {
            cmd.env(k, v);
        }
        ensure_utf8_locale(&mut cmd);
        cmd.env("TERM", "xterm-256color");
        cmd.env("TERM_PROGRAM", "Mainframe");
        cmd.env("ZSH_DOTENV_PROMPT", "false");

        let child = pair.slave.spawn_command(cmd).map_err(|e| format!("spawn failed: {e}"))?;
        let cloned_reader = pair.master.try_clone_reader().map_err(|e| format!("reader clone failed: {e}"))?;
        let writer = pair.master.take_writer().map_err(|e| format!("take_writer failed: {e}"))?;

        // Insert FIRST so a fast EOF can never race ahead of registration (C3).
        self.lock_sessions().insert(
            id.to_string(),
            Session { master: pair.master, input: writer::spawn_writer(writer, id.to_string()), child },
        );

        let id_owned = id.to_string();
        let reap_tx = self.reap_tx.clone();
        std::thread::spawn(move || {
            reader::run_reader_loop(cloned_reader, id_owned, reap_tx, on_data, on_exit);
        });

        Ok(())
    }

    /// Queues `data` for the program and returns at once.
    pub fn write(&self, id: &str, data: &str) -> Result<(), String> {
        self.drain_reaped();
        let guard = self.lock_sessions();
        let s = guard.get(id).ok_or_else(|| format!("no terminal {id}"))?;
        s.input.send(data.to_string()).map_err(|e| format!("write failed: {e}"))
    }

    pub fn resize(&self, id: &str, cols: u16, rows: u16) -> Result<(), String> {
        let guard = self.lock_sessions();
        let s = guard.get(id).ok_or_else(|| format!("no terminal {id}"))?;
        s.master
            .resize(PtySize { rows, cols, pixel_width: 0, pixel_height: 0 })
            .map_err(|e| format!("resize failed: {e}"))
    }

    /// Kill a terminal. `child.kill()` runs FIRST (closes the slave fd → the
    /// cloned reader hits EOF → the reader thread ends + fires on_exit), THEN we
    /// remove the session. The reader's EOF is the load-bearing mechanism (C2).
    pub fn kill(&self, id: &str) {
        let mut guard = self.lock_sessions();
        if let Some(mut s) = guard.remove(id) {
            let _ = s.child.kill();
        }
        // The reader thread pushes `id` onto reap_tx after EOF; draining later
        // is a harmless no-op since the entry is already gone.
    }

    pub fn kill_all(&self) {
        let mut guard = self.lock_sessions();
        for (_, s) in guard.iter_mut() {
            let _ = s.child.kill(); // kill first → readers EOF → on_exit fires
        }
        guard.clear();
    }
}

#[tauri::command]
pub fn terminal_create(
    id: String,
    cwd: String,
    cols: u16,
    rows: u16,
    on_data: Channel,
    on_exit: Channel<ExitEvent>,
    manager: State<'_, TerminalManager>,
) -> Result<(), String> {
    let data_ch = on_data.clone();
    let exit_ch = on_exit.clone();
    manager.spawn(
        &id,
        &cwd,
        cols,
        rows,
        move |bytes| {
            if let Err(e) = data_ch.send(InvokeResponseBody::Raw(bytes)) {
                tracing::warn!(%e, "terminal on_data channel send failed");
            }
        },
        move |code| {
            if let Err(e) = exit_ch.send(ExitEvent { code }) {
                tracing::warn!(%e, "terminal on_exit channel send failed");
            }
        },
    )
}

#[tauri::command]
pub fn terminal_write(
    id: String,
    data: String,
    manager: State<'_, TerminalManager>,
) -> Result<(), String> {
    manager.write(&id, &data)
}

#[tauri::command]
pub fn terminal_resize(
    id: String,
    cols: u16,
    rows: u16,
    manager: State<'_, TerminalManager>,
) -> Result<(), String> {
    manager.resize(&id, cols, rows)
}

#[tauri::command]
pub fn terminal_kill(id: String, manager: State<'_, TerminalManager>) {
    manager.kill(&id);
}

#[cfg(test)]
mod tests;
