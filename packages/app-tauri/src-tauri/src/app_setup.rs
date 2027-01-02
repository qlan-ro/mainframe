use crate::{
    daemon_port, env_boot, launch_daemon, menu, presence, preview_frame_policy, DaemonPort,
    PreviewManager, TerminalManager,
};
use std::sync::Arc;
use tauri::Manager;

pub(super) fn setup(
    app: &mut tauri::App,
    env_boot: env_boot::EnvBoot,
) -> Result<(), Box<dyn std::error::Error>> {
    let port = daemon_port();
    app.manage(TerminalManager::new(env_boot.shared_env()));
    app.manage(DaemonPort(port));
    app.manage(PreviewManager::new());
    app.manage(crate::cloud_session::CloudSession::new());
    app.manage(crate::credential_approval::desk());
    app.manage(crate::personal_worker::init(app.handle()));
    app.manage(crate::computer_helper::ComputerHelper::new());

    // Start the daemon before creating the window so it boots in parallel with WKWebView.
    launch_daemon(app.handle().clone(), env_boot);
    #[cfg(target_os = "macos")]
    crate::computer_helper::start(app.handle(), port);
    #[cfg(target_os = "macos")]
    app.manage(crate::tunnel_awake::start(port));

    #[cfg(target_os = "macos")]
    {
        crate::quit::install_native_quit(app.handle());
        crate::banner::listen(app.handle());
        crate::selected_text::offer_service(app.handle());
    }
    create_window(app, port);
    #[cfg(feature = "mcp-bridge")]
    crate::mcp_bridge::grant_capability(app.handle());

    let menu_handle = app.handle().clone();
    if let Err(err) = app.run_on_main_thread(move || install_menu(&menu_handle)) {
        tracing::warn!(error = %err, "could not defer menu installation; installing inline");
        install_menu(app.handle());
    }

    let forwards = app.state::<crate::personal_worker::PersonalWorkers>();
    let followed = Arc::new(presence::remote::Followed::new(Arc::clone(
        forwards.sessions(),
    )));
    app.manage(Arc::clone(&followed));
    presence::start_presence_reporter(port, followed);

    #[cfg(not(debug_assertions))]
    crate::updater::schedule_update_checks(app.handle().clone());
    Ok(())
}

/// Ends what the main page opened. A reload skips React cleanup, and the new page
/// knows none of the old one's terminals and previews.
pub(super) fn release_page<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(terminals) = app.try_state::<TerminalManager>() {
        terminals.kill_all();
    }
    if let Some(previews) = app.try_state::<PreviewManager>() {
        previews.kill_all();
    }
    if let Some(session) = app.try_state::<crate::cloud_session::CloudSession>() {
        session.release_all();
    }
}

fn install_menu(app: &tauri::AppHandle) {
    match menu::build_menu(app) {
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

fn cache_control_for_path(path: &str) -> &'static str {
    if path.starts_with("/assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-store"
    }
}

fn create_window(app: &tauri::App, port: u16) {
    let window_config = app.config().app.windows[0].clone();
    #[cfg(target_os = "macos")]
    let window_config = {
        let mut config = window_config;
        crate::window_placement::restore(app, &mut config);
        config
    };
    let mut window_builder = tauri::WebviewWindowBuilder::from_config(app.handle(), &window_config)
        .expect("invalid main window config");
    if system_prefers_dark() {
        window_builder = window_builder.background_color(tauri::window::Color(29, 29, 29, 255));
    }
    #[cfg(target_os = "macos")]
    let window_builder = window_builder
        .transparent(true)
        .visible(!crate::window_placement::restoring(&window_config) && window_config.visible);
    let boot_script = format!("window.__MAINFRAME_BOOT_PORT__ = {port};");
    let dev = app
        .config()
        .build
        .dev_url
        .clone()
        .filter(|_| tauri::is_dev());
    #[cfg(not(target_os = "linux"))]
    let window_builder = window_builder
        .on_navigation(move |url| crate::main_window::allow_navigation(dev.as_ref(), url));
    let _window = window_builder
        .initialization_script(&boot_script)
        .on_web_resource_request(move |request, response| {
            response.headers_mut().insert(
                tauri::http::header::CACHE_CONTROL,
                tauri::http::HeaderValue::from_static(cache_control_for_path(request.uri().path())),
            );
            preview_frame_policy::allow_daemon_frames(response.headers_mut(), port);
        })
        .build()
        .expect("failed to create main window");
    #[cfg(target_os = "macos")]
    {
        crate::main_window::allow_embedded_frames(&_window);
        crate::link_preconnect::turn_off(&_window);
        crate::window_placement::finish(&_window, &window_config);
    }
    #[cfg(target_os = "linux")]
    crate::main_window::guard_main_response(&_window, dev);
    tracing::info!("main window created");
}

/// Whether the system appearance is dark, read in-process from `NSUserDefaults` on macOS.
fn system_prefers_dark() -> bool {
    #[cfg(target_os = "macos")]
    {
        use objc2_foundation::{ns_string, NSUserDefaults};

        let defaults = NSUserDefaults::standardUserDefaults();
        defaults
            .stringForKey(ns_string!("AppleInterfaceStyle"))
            .is_some_and(|style| style.to_string().eq_ignore_ascii_case("dark"))
    }
    #[cfg(not(target_os = "macos"))]
    {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::cache_control_for_path;

    #[test]
    fn hashed_assets_are_immutable_and_html_is_no_store() {
        assert_eq!(
            cache_control_for_path("/assets/index-abc123.js"),
            "public, max-age=31536000, immutable"
        );
        assert_eq!(cache_control_for_path("/index.html"), "no-store");
        assert_eq!(cache_control_for_path("/"), "no-store");
        assert_eq!(cache_control_for_path("/boot-theme.js"), "no-store");
    }

    #[cfg(unix)]
    #[test]
    fn reloading_the_page_ends_the_programs_in_its_terminals() {
        use crate::TerminalManager;
        use tauri::Manager;

        let app = tauri::test::mock_app();
        app.manage(TerminalManager::new(crate::shell_env::Env::new()));
        let terminals = app.state::<TerminalManager>();
        let (ended, exit) = std::sync::mpsc::channel();
        let server = ["/bin/sleep".to_string(), "600".to_string()];
        let on_exit = move |_code: Option<i32>| {
            let _ = ended.send(());
        };
        terminals
            .spawn_program("server", &server, 80, 24, |_| {}, on_exit)
            .unwrap();

        super::release_page(app.handle());

        let wait = std::time::Duration::from_secs(30);
        assert!(exit.recv_timeout(wait).is_ok(), "the server still runs");
        assert_eq!(terminals.count(), 0);
    }
}
