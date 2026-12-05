use std::path::PathBuf;

/// Locate the Rust `mainframe-daemon` binary.
///
/// Precedence:
///   1. `MAINFRAME_RUST_DAEMON_PATH` env override — dev / CI (both profiles).
///   2. Bundled externalBin next to the exe — **release only**.
///   3. Monorepo `packages/core-rs/target/{release,debug}/mainframe-daemon` — dev.
///
/// In debug the bundled binary is skipped so a stale packaged artifact never
/// shadows a fresh `cargo build`. An explicit env override is always honored.
pub(super) fn resolve_rust_daemon_bin() -> Result<PathBuf, String> {
    if let Ok(raw) = std::env::var("MAINFRAME_RUST_DAEMON_PATH") {
        let path = PathBuf::from(&raw);
        if path.exists() {
            tracing::info!(path = %path.display(), "rust daemon resolved (env override)");
            return Ok(path);
        }
        return Err(format!("MAINFRAME_RUST_DAEMON_PATH={raw} does not exist"));
    }

    if !cfg!(debug_assertions) {
        if let Some(bundled) = crate::sidecar::find_bundled_rust_daemon() {
            tracing::info!(path = %bundled.display(), "rust daemon resolved (bundled)");
            return Ok(bundled);
        }
    }

    // Dev fallback: walk up to the monorepo root, prefer a release build.
    let exe = std::env::current_exe().map_err(|e| format!("cannot determine exe path: {e}"))?;
    let bin_name = format!("mainframe-daemon{}", std::env::consts::EXE_SUFFIX);
    let mut dir = exe.as_path();
    loop {
        if dir.join("pnpm-workspace.yaml").exists() {
            for profile in ["release", "debug"] {
                let candidate = dir
                    .join("packages/core-rs/target")
                    .join(profile)
                    .join(&bin_name);
                if candidate.exists() {
                    tracing::info!(path = %candidate.display(), "rust daemon resolved (monorepo)");
                    return Ok(candidate);
                }
            }
            return Err(format!(
                "monorepo root at {} but no {bin_name} in packages/core-rs/target/{{release,debug}} — run `cargo build --release -p mainframe-daemon` in packages/core-rs or set MAINFRAME_RUST_DAEMON_PATH",
                dir.display()
            ));
        }
        match dir.parent() {
            Some(parent) => dir = parent,
            None => break,
        }
    }

    Err(
        "could not locate monorepo root (pnpm-workspace.yaml) — set MAINFRAME_RUST_DAEMON_PATH"
            .to_string(),
    )
}
