use std::process::Command;

use tauri::AppHandle;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub author: String,
    pub homedir: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub computer_name: Option<String>,
}

/// The name in System Settings. Other workers show it in their list of paired devices.
fn computer_name() -> Option<String> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    let output = Command::new("/usr/sbin/scutil")
        .args(["--get", "ComputerName"])
        .output()
        .ok()?;
    let name = String::from_utf8(output.stdout).ok()?.trim().to_string();
    (output.status.success() && !name.is_empty()).then_some(name)
}

#[tauri::command(async)]
pub fn get_app_info(app: AppHandle) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        author: "Mainframe Contributors".to_string(),
        homedir: dirs::home_dir()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default(),
        computer_name: computer_name(),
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
