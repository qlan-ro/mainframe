use crate::{
    daemon_port, env_boot, launch_daemon, menu, presence, preview_frame_policy, DaemonPort,
    PreviewManager, TerminalManager,
};
use tauri::Manager;

pub(super) fn setup(
    app: &mut tauri::App,
    env_boot: env_boot::EnvBoot,
) -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(target_os = "macos")]
    crate::quit::install_native_quit(app.handle());
    create_window(app);
    install_menu(app);
    #[cfg(feature = "mcp-bridge")]
    crate::mcp_bridge::grant_capability(app.handle());

    app.manage(TerminalManager::new(env_boot.shared_env()));

    app.manage(DaemonPort(daemon_port()));

    app.manage(PreviewManager::new());

    launch_daemon(app.handle().clone(), env_boot);

    presence::start_presence_reporter(daemon_port());

    #[cfg(not(debug_assertions))]
    crate::updater::schedule_update_checks(app.handle().clone());
    Ok(())
}

fn install_menu(app: &mut tauri::App) {
    match menu::build_menu(app.handle()) {
        Ok(m) => {
            if let Err(e) = app.set_menu(m) {
                tracing::warn!(err = %e, "failed to set application menu");
            }
        }
        Err(e) => {
            tracing::warn!(err = %e, "failed to build application menu");
        }
    }
}

fn create_window(app: &tauri::App) {
    let window_config = app.config().app.windows[0].clone();
    let mut window_builder = tauri::WebviewWindowBuilder::from_config(app.handle(), &window_config)
        .expect("invalid main window config");
    if system_prefers_dark() {
        window_builder = window_builder.background_color(tauri::window::Color(29, 29, 29, 255));
    }
    #[cfg(target_os = "macos")]
    let window_builder = window_builder.transparent(true);
    let main_window = window_builder
        .on_web_resource_request(|_request, response| {
            response.headers_mut().insert(
                tauri::http::header::CACHE_CONTROL,
                tauri::http::HeaderValue::from_static("no-store"),
            );
            preview_frame_policy::allow_daemon_frames(response.headers_mut(), daemon_port());
        })
        .build()
        .expect("failed to create main window");
    tracing::info!("main window created");

    // Manually created windows are not auto-restored by the plugin —
    // reapply the saved geometry explicitly (no-op on first launch).
    {
        use tauri_plugin_window_state::{StateFlags, WindowExt};
        if let Err(e) = main_window.restore_state(StateFlags::all()) {
            tracing::warn!(err = %e, "failed to restore window state");
        }
    }
}

/// Whether the system appearance is dark, asked before any window exists. macOS only: `defaults`
/// exits non-zero when the appearance is light (the key is absent). Called by absolute path and
/// given a short deadline, so a stuck `cfprefsd` can delay startup by at most that long.
fn system_prefers_dark() -> bool {
    #[cfg(target_os = "macos")]
    {
        use std::io::Read;
        use std::process::{Command, Stdio};
        use std::time::{Duration, Instant};

        const DEADLINE: Duration = Duration::from_millis(250);
        let Ok(mut child) = Command::new("/usr/bin/defaults")
            .args(["read", "-g", "AppleInterfaceStyle"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
        else {
            return false;
        };
        let started = Instant::now();
        loop {
            match child.try_wait() {
                Ok(Some(status)) => {
                    let mut out = String::new();
                    if status.success() {
                        if let Some(mut stdout) = child.stdout.take() {
                            let _ = stdout.read_to_string(&mut out);
                        }
                    }
                    return out.trim().eq_ignore_ascii_case("dark");
                }
                Ok(None) if started.elapsed() < DEADLINE => {
                    std::thread::sleep(Duration::from_millis(5))
                }
                _ => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return false;
                }
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        false
    }
}
