#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    allow(
        clippy::unwrap_used,
        clippy::expect_used,
        reason = "Test assertions and scenarios"
    )
)]
mod cli;

use std::process::ExitCode;

use mainframe_runtime::config::{BootPaths, MainframeConfig};
use mainframe_server::bootstrap::BootError;
use tokio::signal;
use tracing::info;

const DAEMON_VERSION: &str = env!("CARGO_PKG_VERSION");
const SIDECAR_PARENT_ARG: &str = "--sidecar-parent-pid=";
/// The exit code the desktop shell takes for "another copy works in the data folder".
const DATA_FOLDER_IN_USE: i32 = 3;

#[tokio::main]
async fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    // Parsing and subcommands run before config, logging or the listener, so
    // help, version and typos never touch the data dir or the port.
    match cli::Invocation::parse(&args) {
        Ok(cli::Invocation::Daemon) => {
            run_daemon(&args).await;
            ExitCode::SUCCESS
        }
        Ok(cli::Invocation::Command(command)) => command.run().await,
        Err(err) => err.report(),
    }
}

async fn run_daemon(args: &[String]) {
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    let fd_limit = mainframe_runtime::process::fd_limit::raise();
    let parent_exit = watch_sidecar_parent(
        args.iter()
            .map(String::as_str)
            .find(|arg| arg.starts_with(SIDECAR_PARENT_ARG)),
    );
    let in_app = args.iter().any(|arg| arg.starts_with(SIDECAR_PARENT_ARG));
    let (config, paths) = load_config();
    let quiet_stdout = args
        .iter()
        .any(|arg| arg == mainframe_runtime::logging::QUIET_STDOUT_ARG);
    let _log_guard = mainframe_runtime::logging::init(&paths.log_dir, quiet_stdout);
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    log_fd_limit(fd_limit);

    // The login-shell PATH is resolved once and passed to every child spawn:
    // setting it on the process env is `unsafe` under edition 2024. The desktop
    // app passes `--shell-env-resolved` when this process already inherits its
    // login-shell env, which skips the probe.
    let shell_env_resolved =
        mainframe_runtime::spawn_env::shell_env_resolved_arg(args.iter().map(String::as_str));
    let resolved_path = mainframe_runtime::ResolvedPath::resolve(shell_env_resolved).await;

    // Generated and persisted on first boot; passed through `AppCtx` rather
    // than set as `AUTH_TOKEN_SECRET` for the same edition-2024 reason.
    let auth_secret = mainframe_runtime::config::ensure_auth_secret()
        .unwrap_or_else(|err| fatal("failed to resolve auth secret", &err));
    let gateway = mainframe_server::worker_role::gateway_from_env()
        .unwrap_or_else(|err| fatal("a project workspace needs its gateway key and socket", &err));
    let boot = mainframe_server::bootstrap::Bootstrap::new(
        config,
        paths,
        resolved_path,
        Some(auth_secret),
        DAEMON_VERSION.into(),
    )
    .strict_auth(mainframe_runtime::config::strict_auth_requested())
    .page_origins(
        mainframe_server::cors_origin::PageOrigins::with_development(
            &mainframe_runtime::config::development_origins(),
        ),
    )
    .gateway(gateway)
    .in_app(in_app);
    let bound = boot.bind().await.unwrap_or_else(|err| boot_failed(&err));
    let daemon = bound
        .build()
        .await
        .unwrap_or_else(|err| fatal("daemon assembly failed", &err));
    if let Err(err) = daemon.serve(shutdown_signal(parent_exit)).await {
        fatal("daemon server failed", &err);
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn log_fd_limit(fd_limit: Result<(Option<u64>, Option<u64>), impl std::fmt::Display>) {
    match fd_limit {
        Ok((before, after)) => info!(?before, ?after, "daemon open file limit"),
        Err(error) => tracing::warn!(%error, "could not raise daemon open file limit"),
    }
}

/// Reads the config before logging exists: logging needs the configured data
/// directory, so a failure here goes to stderr.
fn load_config() -> (MainframeConfig, BootPaths) {
    let loaded = mainframe_runtime::config::get_data_dir().and_then(|config_dir| {
        let config = mainframe_runtime::config::get_config()?;
        let paths = mainframe_runtime::config::boot_paths(&config, &config_dir);
        Ok((config, paths))
    });
    loaded.unwrap_or_else(|err| {
        mainframe_runtime::logging::boot_error("failed to load config", &err);
        std::process::exit(1);
    })
}

fn boot_failed(err: &BootError) -> ! {
    if let BootError::DataFolderInUse { .. } = err {
        tracing::error!(error = %err, "daemon boot failed");
        flush_and_exit(DATA_FOLDER_IN_USE);
    }
    fatal("daemon boot failed", err)
}

/// Logs a fatal boot error and exits. Boot failures have no supervisor to hand
/// a `Result` back to; the RUST RULES permit the abort only here, in `main`.
fn fatal(context: &str, err: &dyn std::fmt::Display) -> ! {
    tracing::error!(error = %err, "{context}");
    flush_and_exit(1);
}

/// Gives the non-blocking log writer a beat to flush before exiting.
/// `process::exit` skips the `WorkerGuard` drop, so without this the fatal line
/// can be lost, the silent death that once hid an EADDRINUSE crash.
fn flush_and_exit(code: i32) -> ! {
    std::thread::sleep(std::time::Duration::from_millis(200));
    std::process::exit(code);
}

fn sidecar_parent_arg(arg: Option<&str>) -> Option<u32> {
    arg?.strip_prefix(SIDECAR_PARENT_ARG)?
        .parse::<u32>()
        .ok()
        .filter(|pid| *pid > 0)
}

fn watch_sidecar_parent(arg: Option<&str>) -> Option<tokio::sync::oneshot::Receiver<()>> {
    #[cfg(unix)]
    {
        let parent = sidecar_parent_arg(arg)?;
        let (sender, receiver) = tokio::sync::oneshot::channel();
        match std::thread::Builder::new()
            .name("sidecar-parent".into())
            .spawn(move || {
                while mainframe_runtime::process::parent_pid() == Some(parent) {
                    std::thread::sleep(std::time::Duration::from_secs(1));
                }
                // Fails only when shutdown has already begun.
                let _ = sender.send(());
                std::thread::sleep(std::time::Duration::from_secs(10));
                tracing::error!("daemon did not exit after losing its host");
                flush_and_exit(1);
            }) {
            Ok(_) => Some(receiver),
            Err(err) => fatal("failed to watch sidecar parent", &err),
        }
    }
    #[cfg(not(unix))]
    {
        let _arg = arg;
        None
    }
}

async fn shutdown_signal(parent_exit: Option<tokio::sync::oneshot::Receiver<()>>) {
    // A handler that cannot be installed leaves no way to stop the daemon
    // cleanly, so it is a fatal boot condition.
    let ctrl_c = async {
        if let Err(err) = signal::ctrl_c().await {
            fatal("failed to install SIGINT handler", &err);
        }
    };

    #[cfg(unix)]
    let terminate = async {
        match signal::unix::signal(signal::unix::SignalKind::terminate()) {
            Ok(mut sigterm) => {
                sigterm.recv().await;
            }
            Err(err) => fatal("failed to install SIGTERM handler", &err),
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    let parent_lost = async {
        if let Some(exit) = parent_exit {
            if exit.await.is_err() {
                tracing::warn!("sidecar parent watcher stopped early");
            }
        } else {
            std::future::pending::<()>().await;
        }
    };

    tokio::select! {
        () = parent_lost => info!("desktop host exited"),
        () = ctrl_c => {}
        () = terminate => {}
    }
    info!("shutdown signal received, draining in-flight requests");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ownership_requires_an_explicit_launch_argument() {
        assert_eq!(
            sidecar_parent_arg(Some("--sidecar-parent-pid=42")),
            Some(42)
        );
        for arg in [
            None,
            Some("42"),
            Some("MAINFRAME_SIDECAR_PARENT_PID=42"),
            Some("--sidecar-parent-pid=0"),
        ] {
            assert_eq!(sidecar_parent_arg(arg), None);
        }
    }
}
