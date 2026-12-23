use tauri::AppHandle;

#[derive(serde::Serialize)]
pub struct AppInfo {
    pub version: String,
    pub author: String,
    pub homedir: String,
}

#[tauri::command]
pub fn get_app_info(app: AppHandle) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        author: "Mainframe Contributors".to_string(),
        homedir: dirs::home_dir()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default(),
    }
}

#[tauri::command]
pub fn get_homedir() -> String {
    dirs::home_dir()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default()
}

/// Page zoom of the calling webview. Tauri's own command takes any label, so
/// the main window could enlarge the approval window until it hides a warning.
#[tauri::command]
pub fn set_ui_zoom(webview: tauri::Webview, factor: f64) -> Result<(), String> {
    webview.set_zoom(factor).map_err(|e| e.to_string())
}
