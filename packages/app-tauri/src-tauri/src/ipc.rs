//! The commands the app's own pages may call.

use crate::{
    app_links, arrivals, banner, cloud_session, commands, computer_helper, credential_approval,
    graphite, log_sink, personal_worker, presence, preview, terminal, updater,
};

pub(super) fn ipc_handler(
) -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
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
        commands::app_info::get_app_info,
        credential_approval::commands::credential_signer_check,
        credential_approval::commands::credential_request_open,
        commands::auth::get_local_voice_token,
        commands::auth::get_local_provider_setup_token,
        commands::app_info::get_homedir,
        commands::app_info::set_ui_zoom,
        get_daemon_port,
        get_daemon_status,
        get_daemon_failure,
        owns_daemon,
        commands::fs::show_item_in_folder,
        commands::fs::open_path,
        commands::fs::read_file_base64,
        commands::fs::get_platform,
        tunnel_keep_awake,
        commands::copy_file::copy_file,
        commands::download::save_download,
        terminal::terminal_create,
        terminal::terminal_write,
        terminal::terminal_resize,
        terminal::terminal_kill,
        log_sink::host_log,
        presence::report_activity,
        presence::remote::presence_follow,
        preview::preview_create,
        preview::preview_navigate,
        preview::preview_set_bounds,
        preview::preview_set_visible,
        preview::preview_capture,
        preview::preview_destroy,
        preview::preview_eval,
        updater::updater_check,
        updater::updater_download,
        updater::updater_install,
        updater::updater_live_work,
        commands::daemons::daemons_list,
        commands::daemons::daemons_upsert,
        commands::daemons::daemons_remove,
        commands::daemons::daemon_token_get,
        commands::daemons::daemon_token_set,
        cloud_session::cloud_session_get,
        cloud_session::cloud_session_set,
        cloud_session::cloud_session_delete,
        cloud_session::cloud_session_lock,
        cloud_session::cloud_session_unlock,
        app_links::take_opened_link,
        arrivals::take_arrival,
        banner::show_banner,
        crate::quit::quit_now,
        crate::main_window::close_main_window,
        computer_helper::commands::computer_helper_status,
        computer_helper::commands::computer_helper_try_again,
        computer_helper::commands::computer_helper_open_setup,
        computer_helper::commands::computer_helper_open_permission,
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

#[tauri::command]
fn get_daemon_port() -> u16 {
    crate::daemon_port()
}

#[tauri::command]
fn get_daemon_status() -> String {
    crate::DAEMON.status()
}

#[tauri::command]
fn get_daemon_failure() -> Option<String> {
    crate::DAEMON.failure()
}

#[tauri::command]
fn owns_daemon(pid: u32) -> bool {
    crate::DAEMON.owns(pid)
}

#[tauri::command]
fn tunnel_keep_awake(app: tauri::AppHandle, enabled: Option<bool>) -> Option<bool> {
    #[cfg(target_os = "macos")]
    {
        use tauri::Manager;
        Some(
            app.state::<crate::tunnel_awake::Preference>()
                .update(enabled),
        )
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, enabled);
        None
    }
}
