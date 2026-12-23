mod app_links;
mod app_setup;
mod cloud_session;
mod commands;
mod credential_approval;
mod daemon_binary;
mod daemon_launch;
mod env_boot;
mod graphite;
mod log_sink;
#[cfg(feature = "mcp-bridge")]
mod mcp_bridge;
mod media_permission;
mod memory_logger;
mod menu;
mod personal_worker;
mod presence;
mod preview;
mod preview_frame_policy;
mod quit;
mod shell_env;
mod sidecar;
mod terminal;
mod updater;
#[cfg(target_os = "macos")]
mod window_placement;

use std::path::PathBuf;

use tauri::{Emitter, Manager};

// Re-export commands at crate root so generate_handler! can find them.
use commands::{
    daemon_token_get, daemon_token_set, daemons_list, daemons_remove, daemons_upsert, get_app_info,
    get_homedir, get_local_voice_token, get_platform, open_path, read_file, read_file_base64,
    set_ui_zoom, show_item_in_folder,
};
use presence::{report_activity, DaemonPort};
use preview::{
    preview_capture, preview_create, preview_destroy, preview_eval, preview_navigate,
    preview_set_bounds, preview_set_visible, PreviewManager,
};
use terminal::{terminal_create, terminal_kill, terminal_resize, terminal_write, TerminalManager};

/// Retains ownership of the sidecar for shutdown and memory sampling. Filled by the
/// background launch once the daemon env is ready (see `launch_daemon`).
static DAEMON: daemon_launch::DaemonSlot = daemon_launch::DaemonSlot::new();

/// Daemon HTTP/WS port for this session. Configurable via the `DAEMON_PORT` env
/// (the dev launch configs set it, alongside `VITE_DAEMON_HTTP_PORT`); falls back
/// to the daemon default.
fn daemon_port() -> u16 {
    parse_daemon_port(std::env::var("DAEMON_PORT").ok())
}

fn daemon_data_dir_override(raw: Option<std::ffi::OsString>) -> Option<PathBuf> {
    raw.map(PathBuf::from)
}

/// Parse a raw `DAEMON_PORT` value, falling back to 31415 when unset or invalid.
fn parse_daemon_port(raw: Option<String>) -> u16 {
    raw.and_then(|s| s.parse::<u16>().ok()).unwrap_or(31415)
}

/// True when `MAINFRAME_EXTERNAL_DAEMON` opts out of spawning — the renderer then
/// connects to a daemon the user started themselves (matches the Electron flag).
fn external_daemon() -> bool {
    matches!(
        std::env::var("MAINFRAME_EXTERNAL_DAEMON").as_deref(),
        Ok("1") | Ok("true")
    )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Keep the logging guard alive until the event loop returns.
    let _log_guard = log_sink::init_logging();

    memory_logger::start_memory_logger();

    let env_boot = env_boot::EnvBoot::start(env_boot::EnvBootConfig::for_app());

    let windows = tauri_plugin_window_state::Builder::new()
        .with_denylist(&[credential_approval::WINDOW_LABEL]);
    #[cfg(target_os = "macos")]
    let windows = windows.skip_initial_state("main");

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Window geometry persistence (position/size/monitor) — without it the
        // window opens on the primary display every launch.
        .plugin(windows.build())
        // Child-preview → app callbacks; a plugin so the remote capability
        // (capabilities/preview.json) can grant exactly these four commands.
        .plugin(preview::bridge_plugin::init())
        // Approving a credential change; a plugin so that only the approval
        // window (capabilities/credential-approval.json) can do it.
        .plugin(credential_approval::init());

    // Dev/packaged-QA only: MCP Bridge plugin (webview automation for the Tauri
    // MCP server). Behind the non-default `mcp-bridge` feature (enabled by
    // `tauri:dev` or `mcp-bridge-qa`) so the crate is compiled out of release
    // builds entirely.
    #[cfg(feature = "mcp-bridge")]
    let builder = builder.plugin(mcp_bridge::plugin());

    builder
        .on_menu_event(|app, event| {
            menu::handle_menu_event(app, event.id().as_ref());
        })
        .invoke_handler(ipc_handler())
        .on_permission_request(|webview, kind| media_permission::decide(webview.label(), kind))
        .setup(move |app| app_setup::setup(app, env_boot))
        .on_page_load(|webview, payload| {
            // Reloading the main page skips React cleanup and leaves native preview children alive.
            if webview.label() == "main"
                && matches!(payload.event(), tauri::webview::PageLoadEvent::Started)
            {
                if let Some(mgr) = webview.app_handle().try_state::<PreviewManager>() {
                    mgr.kill_all();
                }
                if let Some(session) = webview.try_state::<cloud_session::CloudSession>() {
                    session.release_all();
                }
            }
        })
        .build(context())
        .expect("error while running tauri application")
        .run(quit::on_run_event);
}

/// The macro embeds `Info.plist` as a symbol, so it can stand only once.
fn context<R: tauri::Runtime>() -> tauri::Context<R> {
    tauri::generate_context!()
}

fn ipc_handler() -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    let handler = app_commands();
    move |invoke| {
        // App commands are open to every local window, so the approval window,
        // which needs none of them, is kept out here.
        if invoke.message.webview_ref().window_ref().label() == credential_approval::WINDOW_LABEL {
            invoke.resolver.reject("not available in this window");
            return true;
        }
        handler(invoke)
    }
}

fn app_commands() -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        graphite::set_sidebar_material,
        get_app_info,
        credential_approval::commands::credential_signer_check,
        credential_approval::commands::credential_request_open,
        get_local_voice_token,
        get_homedir,
        set_ui_zoom,
        get_daemon_port,
        get_daemon_status,
        show_item_in_folder,
        open_path,
        read_file,
        read_file_base64,
        get_platform,
        terminal_create,
        terminal_write,
        terminal_resize,
        terminal_kill,
        log_sink::host_log,
        report_activity,
        preview_create,
        preview_navigate,
        preview_set_bounds,
        preview_set_visible,
        preview_capture,
        preview_destroy,
        preview_eval,
        updater::updater_check,
        updater::updater_download,
        updater::updater_install,
        daemons_list,
        daemons_upsert,
        daemons_remove,
        daemon_token_get,
        daemon_token_set,
        cloud_session::cloud_session_get,
        cloud_session::cloud_session_set,
        cloud_session::cloud_session_delete,
        cloud_session::cloud_session_lock,
        cloud_session::cloud_session_unlock,
        app_links::take_opened_link,
        personal_worker::commands::personal_worker_check_server,
        personal_worker::commands::personal_worker_install,
        personal_worker::commands::personal_worker_start,
        personal_worker::commands::personal_worker_start_workspace,
        personal_worker::commands::personal_worker_reconnect,
        personal_worker::commands::personal_worker_disconnect,
        personal_worker::commands::personal_worker_stop,
        personal_worker::commands::personal_worker_list,
        personal_worker::commands::personal_worker_providers,
        personal_worker::commands::personal_worker_install_provider,
        personal_worker::commands::personal_worker_sign_in,
    ]
}

/// Launch the daemon on a background thread, then report it to the renderer.
///
/// With a cached login-shell env this spawns at once; otherwise it waits for the
/// capture (bounded by `env_boot::DAEMON_ENV_WAIT`, then the fallback env). The
/// window already exists, so the renderer polls `get_daemon_status` (`starting`
/// until the spawn) and receives `daemon:status` afterwards.
fn launch_daemon(app: tauri::AppHandle, env_boot: env_boot::EnvBoot) {
    let spawned = std::thread::Builder::new()
        .name("daemon-launch".into())
        .spawn(move || {
            // External daemon: the user (or a separate process) runs the daemon
            // themselves (MAINFRAME_EXTERNAL_DAEMON) — don't spawn and don't wait
            // for the env; the renderer connects to it on daemon_port().
            let launched = if external_daemon() {
                tracing::info!(
                    port = daemon_port(),
                    "MAINFRAME_EXTERNAL_DAEMON set — not spawning; assuming an external daemon"
                );
                DAEMON.launch(|| Ok(sidecar::DaemonHandle::external()))
            } else {
                // `launch_with` logs which env (cached / login_shell / fallback) it used.
                // Only a real capture lets the daemon skip its own login-shell probe.
                daemon_launch::launch_with(&DAEMON, &env_boot, |env, source| {
                    boot_rust_daemon(env, source != env_boot::EnvSource::Fallback)
                })
            };
            let Some(result) = launched else { return };
            let started = result.is_ok();
            report_daemon_launch(&app, result);
            if started {
                credential_approval::register_on_start(&app);
            }
        });
    if let Err(err) = spawned {
        tracing::error!(error = %err, "could not start the daemon launch thread");
    }
}

fn report_daemon_launch(app: &tauri::AppHandle, result: Result<&sidecar::DaemonHandle, String>) {
    let status = match &result {
        Ok(handle) => format!("started:pid={}", handle.pid().unwrap_or(0)),
        Err(err) => {
            tracing::error!(error = %err, "daemon failed to start");
            format!("error:{err}")
        }
    };
    if let Err(err) = app.emit("daemon:status", &status) {
        tracing::warn!(error = %err, "could not emit daemon:status");
    }

    // Surface an unexpected daemon death (bind failure, crash) to the renderer —
    // otherwise the UI keeps polling a port that may be owned by a stale daemon
    // and everything skews silently.
    if let Ok(handle) = result {
        let app_handle = app.clone();
        handle.watch_exit(move |code| {
            let code_label = code
                .map(|c| c.to_string())
                .unwrap_or_else(|| "signal".into());
            tracing::error!(code = %code_label, "daemon sidecar exited unexpectedly");
            if let Some(win) = app_handle.get_webview_window("main") {
                let _ = win.emit(
                    "daemon:status",
                    &format!("error:daemon exited (code {code_label})"),
                );
            }
        });
    }
}

/// Boot the Rust `mainframe-daemon` binary directly.
///
/// The daemon reads DAEMON_PORT + MAINFRAME_DATA_DIR from its own env; the
/// login-shell env (incl. PATH) is passed through as the daemon's own env so it
/// AND its adapter children inherit the resolved PATH.
fn boot_rust_daemon(
    shell_env: &std::collections::HashMap<String, String>,
    shell_env_resolved: bool,
) -> Result<sidecar::DaemonHandle, String> {
    let daemon_bin = daemon_binary::resolve_rust_daemon_bin()?;

    tracing::info!(
        daemon = %daemon_bin.display(),
        port = daemon_port(),
        "booting rust daemon sidecar"
    );

    sidecar::spawn_daemon(sidecar::SidecarConfig {
        program: sidecar::DaemonProgram { daemon_bin },
        shell_env: shell_env.clone(),
        shell_env_resolved,
        daemon_port: daemon_port(),
        data_dir: daemon_data_dir_override(std::env::var_os("MAINFRAME_DATA_DIR")),
    })
}

#[cfg(test)]
mod daemon_port_tests;

// ── Commands exposed to the renderer ─────────────────────────────────────────

#[tauri::command]
fn get_daemon_port() -> u16 {
    daemon_port()
}

#[tauri::command]
fn get_daemon_status() -> String {
    DAEMON.status()
}
