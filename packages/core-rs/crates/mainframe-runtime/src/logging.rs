//! Daemon logging setup: a daily-rotated file
//! `<configured dataDir>/logs/server.<YYYY-MM-DD>.log` keeping the last week,
//! `LOG_LEVEL`/`LOG_TO_STDOUT` env handling, and stdout added off-production.
//! The log line format is not a wire contract (logs are never consumed by
//! clients), so the tracing text/field format is used.

use std::path::Path;
use tracing_appender::non_blocking::WorkerGuard;
use tracing_appender::rolling::{RollingFileAppender, Rotation};
use tracing_subscriber::EnvFilter;
use tracing_subscriber::prelude::*;

/// Daily `server.*` files kept; the appender prunes older ones at start-up and
/// on every rotation. A same-day restart keeps one fewer, so 8 always covers a
/// full week.
const RETAINED_LOG_FILES: usize = 8;

/// Resolves a raw `LOG_LEVEL` value, falling back to `info` for anything else.
/// Takes the value as an argument so tests need no `std::env::set_var`.
fn resolve_level_from(raw: Option<&str>) -> &'static str {
    match raw.unwrap_or_default().trim().to_lowercase().as_str() {
        "trace" => "trace",
        "debug" => "debug",
        "warn" => "warn",
        // tracing has no "fatal" level.
        "error" | "fatal" => "error",
        _ => "info",
    }
}

fn resolve_level() -> &'static str {
    resolve_level_from(std::env::var("LOG_LEVEL").ok().as_deref())
}

/// Initializes the global `tracing` subscriber, writing into `log_dir` (resolved
/// by [`crate::config::boot_paths`]). Call once at process boot.
///
/// Returns the `WorkerGuard` for the file appender; the caller must keep it alive
/// for the process lifetime or buffered log lines are lost on exit. Returns
/// `None` if the file appender cannot be built (stdout-only fallback).
pub fn init(log_dir: &Path) -> Option<WorkerGuard> {
    let level = resolve_level();
    let appender = match file_appender(log_dir) {
        Ok(appender) => appender,
        Err(error) => {
            tracing_subscriber::fmt()
                .with_env_filter(EnvFilter::new(level))
                .init();
            tracing::warn!(%error, "file logging unavailable, using stdout only");
            return None;
        }
    };
    let (non_blocking, guard) = tracing_appender::non_blocking(appender);
    let file_layer = tracing_subscriber::fmt::layer()
        .with_ansi(false)
        .with_writer(non_blocking);
    let is_prod = std::env::var("NODE_ENV").as_deref() == Ok("production");
    let force_stdout = std::env::var("LOG_TO_STDOUT").as_deref() == Ok("true");
    let stdout_layer = (!is_prod || force_stdout)
        .then(|| tracing_subscriber::fmt::layer().with_writer(std::io::stdout));

    tracing_subscriber::registry()
        .with(EnvFilter::new(level))
        .with(file_layer)
        .with(stdout_layer)
        .init();
    tracing::info!(log_level = %level, "logger initialized");
    Some(guard)
}

fn file_appender(log_dir: &Path) -> Result<RollingFileAppender, Box<dyn std::error::Error>> {
    crate::fs::create_private_dir_all(log_dir)?;
    Ok(RollingFileAppender::builder()
        .rotation(Rotation::DAILY)
        .filename_prefix("server")
        .filename_suffix("log")
        .max_log_files(RETAINED_LOG_FILES)
        .build(log_dir)?)
}

pub fn boot_error(context: &str, error: &dyn std::fmt::Display) {
    let subscriber = tracing_subscriber::fmt()
        .with_writer(std::io::stderr)
        .with_ansi(false)
        .finish();
    tracing::subscriber::with_default(subscriber, || {
        tracing::error!(%error, "{context}");
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_level_falls_back_to_info() {
        assert_eq!(resolve_level_from(None), "info");
    }

    #[test]
    fn resolve_level_accepts_valid_level() {
        assert_eq!(resolve_level_from(Some("debug")), "debug");
    }

    #[test]
    fn resolve_level_maps_fatal_to_error() {
        assert_eq!(resolve_level_from(Some("fatal")), "error");
    }

    #[test]
    fn resolve_level_rejects_unknown_level() {
        assert_eq!(resolve_level_from(Some("verbose")), "info");
    }

    #[test]
    fn resolve_level_trims_and_lowercases() {
        assert_eq!(resolve_level_from(Some("  WARN  ")), "warn");
    }

    #[test]
    fn the_appender_keeps_only_the_last_week_of_server_logs() {
        let dir = tempfile::tempdir().unwrap();
        for day in 1..=9 {
            std::fs::write(dir.path().join(format!("server.2000-01-0{day}.log")), "").unwrap();
        }
        std::fs::write(dir.path().join("app-tauri.2000-01-01.log"), "").unwrap();
        drop(file_appender(dir.path()).unwrap());
        let names: Vec<String> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        let server_logs = names
            .iter()
            .filter(|name| name.starts_with("server."))
            .count();
        assert_eq!(server_logs, RETAINED_LOG_FILES);
        assert!(names.contains(&"app-tauri.2000-01-01.log".to_string()));
    }
}
