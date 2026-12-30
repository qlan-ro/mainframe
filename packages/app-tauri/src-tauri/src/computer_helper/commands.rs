//! What Settings may ask about the helper.

use serde::Deserialize;
use tauri::{AppHandle, State};

use super::{ComputerHelper, Status};

/// Mirrors `ComputerPermission` in `packages/types/src/computer.ts`.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Permission {
    ScreenRecording,
    Accessibility,
}

impl Permission {
    /// Its page in Privacy & Security.
    fn settings_url(self) -> String {
        let page = match self {
            Self::ScreenRecording => "ScreenCapture",
            Self::Accessibility => "Accessibility",
        };
        format!("x-apple.systempreferences:com.apple.preference.security?Privacy_{page}")
    }
}

#[tauri::command]
pub fn computer_helper_status(helper: State<'_, ComputerHelper>) -> Status {
    helper.status()
}

#[tauri::command]
pub fn computer_helper_try_again(helper: State<'_, ComputerHelper>) {
    helper.try_again();
}

#[tauri::command(async)]
pub fn computer_helper_open_setup(helper: State<'_, ComputerHelper>) -> Result<(), String> {
    // Opened without its arguments it would only quit again.
    if helper.status() != Status::Running {
        return Err("The helper isn’t running.".into());
    }
    #[cfg(target_os = "macos")]
    return super::launch::show_setup();
    #[cfg(not(target_os = "macos"))]
    Err("Computer Use needs a Mac.".into())
}

#[tauri::command]
pub fn computer_helper_open_permission(
    app: AppHandle,
    permission: Permission,
) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;

    if !cfg!(target_os = "macos") {
        return Err("Computer Use needs a Mac.".into());
    }
    app.opener()
        .open_url(permission.settings_url(), None::<&str>)
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::Permission;

    #[test]
    fn each_permission_opens_its_own_page() {
        let page = |name: &str| {
            serde_json::from_str::<Permission>(&format!("\"{name}\""))
                .unwrap()
                .settings_url()
        };
        let base = "x-apple.systempreferences:com.apple.preference.security?";
        assert_eq!(
            page("screenRecording"),
            format!("{base}Privacy_ScreenCapture")
        );
        assert_eq!(
            page("accessibility"),
            format!("{base}Privacy_Accessibility")
        );
    }
}
