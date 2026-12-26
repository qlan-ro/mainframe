//! Resolves the user's interactive-shell `PATH` at boot so every child process
//! the daemon spawns (claude/codex CLIs, title generation, LSP servers, launch
//! processes, `ps`/`lsof`/`pgrep`) gets a full toolchain PATH, and so CLI
//! detection ([`ResolvedPath::find`]) scans the same directories. In a
//! packaged app the daemon starts from a bare launchd/login PATH
//! (`/usr/bin:/bin:…`), so without this the CLIs live in `/opt/homebrew/bin`
//! or `~/.local/bin` and spawns fail with `ENOENT`.
//!
//! Under edition 2024 `std::env::set_var` is `unsafe` and these crates are
//! `#![forbid(unsafe_code)]`, so the resolved value cannot be written back into
//! the process env. Instead it is captured once at boot as a [`ResolvedPath`]
//! and threaded explicitly into every spawn site as an `env("PATH", …)` override.
//!
//! The desktop app already captures the login-shell env (and caches it), so a
//! sidecar it spawns gets that env as its own process env plus the
//! [`SHELL_ENV_RESOLVED_ARG`] launch argument. The daemon then takes `PATH` from
//! its own env and skips the probe, which otherwise delays the HTTP bind by the
//! whole interactive start-up of the user's shell. A daemon started any other
//! way (standalone, CLI, remote) has no such argument and probes as before. An
//! argument, unlike an env var, is never inherited by the daemon's children.

mod provider_dirs;

use std::ffi::OsStr;
use std::sync::Arc;
use std::time::Duration;

pub use provider_dirs::PROVIDER_BIN_DIRS_ENV;

/// Bounds a login shell that hangs at start-up. Well past a healthy shell, which
/// takes about 1.5s, or a slow one on a cold boot, which gets no second probe.
const SHELL_PROBE_TIMEOUT: Duration = Duration::from_secs(30);

/// Interactive start-up files may print anything, so the value is fenced.
const SHELL_PROBE_OPEN: &str = "<mf-path>";
const SHELL_PROBE_CLOSE: &str = "</mf-path>";

/// Passed by the desktop app to the sidecar it spawns when the process env it
/// hands over is the user's resolved login-shell env. The handover is the
/// child's own env (local to the process tree, never sent anywhere); only the
/// PATH entry count is logged.
pub const SHELL_ENV_RESOLVED_ARG: &str = "--shell-env-resolved";

/// Whether the launch arguments (without the program name) carry
/// [`SHELL_ENV_RESOLVED_ARG`].
pub fn shell_env_resolved_arg<'a>(args: impl IntoIterator<Item = &'a str>) -> bool {
    args.into_iter().any(|arg| arg == SHELL_ENV_RESOLVED_ARG)
}

/// The login-shell-resolved `PATH`, captured once at boot and threaded into
/// child-process spawns. Cheap to clone (`Arc<str>` inside).
#[derive(Clone, Debug)]
pub struct ResolvedPath(Arc<str>);

impl ResolvedPath {
    pub fn apply(&self, command: &mut tokio::process::Command) {
        command.env("PATH", self.as_str());
    }

    pub fn find(&self, name: &str) -> Option<std::path::PathBuf> {
        use std::os::unix::fs::PermissionsExt;
        std::env::split_paths(self.as_str())
            .map(|dir| dir.join(name))
            .find(|path| {
                path.metadata().is_ok_and(|metadata| {
                    metadata.is_file() && metadata.permissions().mode() & 0o111 != 0
                })
            })
    }

    /// Resolve the interactive-shell `PATH`, falling back to the current
    /// `PATH` plus the common user/toolchain bin dirs when the probe fails.
    ///
    /// Under `E2E_MODE` the probe is skipped: the e2e harness spawns the daemon
    /// with a full inherited `PATH` and re-spawns it once per describe (100+ a
    /// run), where a ~1.5s interactive-shell probe would dominate every boot. The
    /// [`fallback`](Self::fallback) already prepends the toolchain bin dirs to that
    /// inherited `PATH`, so child spawns still resolve.
    ///
    /// `shell_env_resolved` is true when the desktop app passed
    /// [`SHELL_ENV_RESOLVED_ARG`]: the process `PATH` is then used as is.
    ///
    /// Dirs named in [`PROVIDER_BIN_DIRS_ENV`] then lead the result.
    pub async fn resolve(shell_env_resolved: bool) -> Self {
        let resolved = if std::env::var_os("E2E_MODE").is_some() {
            Self::fallback()
        } else {
            let handover = handed_over_path(shell_env_resolved, std::env::var("PATH").ok());
            let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
            Self::resolve_with(handover, &shell, SHELL_PROBE_TIMEOUT).await
        };
        let resolved = match dirs::home_dir() {
            Some(home) => resolved.with_installer_dir(&home),
            None => resolved,
        };
        resolved.lead_with_provider_dirs(std::env::var_os(PROVIDER_BIN_DIRS_ENV).as_deref())
    }

    /// Both provider installers write to `~/.local/bin`, which a shell lists
    /// only once it exists. It goes last, so nothing else resolves differently.
    fn with_installer_dir(self, home: &std::path::Path) -> Self {
        let dir = home.join(".local/bin");
        if std::env::split_paths(self.as_str()).any(|listed| listed == dir) {
            return self;
        }
        Self(Arc::from(format!("{}:{}", self.as_str(), dir.display())))
    }

    fn lead_with_provider_dirs(self, dirs: Option<&OsStr>) -> Self {
        let Some(dirs) = dirs else {
            return self;
        };
        let path = provider_dirs::lead_with(self.as_str(), dirs);
        tracing::info!(
            entries = path.split(':').count(),
            "provider bin dirs lead the resolved PATH"
        );
        Self(Arc::from(path))
    }

    /// Use the handed-over `PATH` when present; otherwise probe `shell`.
    async fn resolve_with(handover: Option<String>, shell: &str, timeout: Duration) -> Self {
        if let Some(path) = handover {
            tracing::info!(
                entries = path.split(':').count(),
                "using the login-shell PATH handed over by the desktop app, skipping the probe"
            );
            return Self(Arc::from(path));
        }
        match probe_login_shell(shell, timeout).await {
            Some(path) => Self(Arc::from(path)),
            None => Self::fallback(),
        }
    }

    /// Prepend `~/.local/bin`, `/usr/local/bin`, and
    /// `/opt/homebrew/bin` (those not already present) to the current `PATH`.
    fn fallback() -> Self {
        let current =
            std::env::var("PATH").unwrap_or_else(|_| "/usr/bin:/bin:/usr/sbin:/sbin".to_string());
        let local_bin = dirs::home_dir().map(|home| format!("{}/.local/bin", home.display()));
        let extra = local_bin
            .iter()
            .map(String::as_str)
            .chain(["/usr/local/bin", "/opt/homebrew/bin"]);
        let seen: std::collections::HashSet<&str> = current.split(':').collect();
        let additions: Vec<&str> = extra.filter(|p| !seen.contains(p)).collect();
        let path = if additions.is_empty() {
            current.clone()
        } else {
            format!("{}:{}", additions.join(":"), current)
        };
        tracing::debug!(
            ?additions,
            total_paths = path.split(':').count(),
            "fallback applied"
        );
        Self(Arc::from(path.as_str()))
    }

    /// Build directly from a `PATH` string (tests, or an already-known value).
    #[must_use]
    pub fn from_value(path: impl Into<Arc<str>>) -> Self {
        Self(path.into())
    }

    /// The resolved `PATH`, ready to pass as `env("PATH", …)`.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// The process `PATH` when the desktop app marked it as already resolved and it
/// is not blank.
fn handed_over_path(shell_env_resolved: bool, path: Option<String>) -> Option<String> {
    path.filter(|path| shell_env_resolved && !path.trim().is_empty())
}

async fn probe_login_shell(shell: &str, timeout: Duration) -> Option<String> {
    let mut command = tokio::process::Command::new(shell);
    command.args([
        "-lic",
        &format!("echo \"{SHELL_PROBE_OPEN}$PATH{SHELL_PROBE_CLOSE}\""),
    ]);
    let output = match crate::process::run_captured(command, Some(timeout)).await {
        Ok(output) => output,
        Err(error) => {
            tracing::warn!(shell, %error, "login shell probe failed, using fallback");
            return None;
        }
    };
    let stdout = String::from_utf8_lossy(&output.stdout);
    let path = fenced_path(&stdout);
    match path {
        Some(path) => tracing::debug!(
            shell,
            entries = path.split(':').count(),
            "resolved from login shell"
        ),
        None => tracing::warn!(shell, "login shell reported no PATH, using fallback"),
    }
    path.map(str::to_string)
}

fn fenced_path(stdout: &str) -> Option<&str> {
    let (_, rest) = stdout.split_once(SHELL_PROBE_OPEN)?;
    let (path, _) = rest.split_once(SHELL_PROBE_CLOSE)?;
    let path = path.trim();
    (!path.is_empty()).then_some(path)
}

#[cfg(test)]
mod tests;
