//! Who may use the microphone and camera. Without a handler wry grants every
//! request, and preview tabs show arbitrary pages.

use tauri::webview::{PermissionKind, PermissionResponse};

/// The microphone goes to the app's own window, for voice. Nothing gets the camera.
pub(crate) fn decide(label: &str, kind: PermissionKind) -> PermissionResponse {
    match kind {
        PermissionKind::Microphone if label == "main" => PermissionResponse::Allow,
        PermissionKind::Microphone | PermissionKind::Camera | PermissionKind::DisplayCapture => {
            PermissionResponse::Deny
        }
        _ => PermissionResponse::Default,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_main_window_may_listen() {
        let microphone = |label| decide(label, PermissionKind::Microphone);
        assert_eq!(microphone("main"), PermissionResponse::Allow);
        for label in ["preview-1", "preview-main", "main-2", ""] {
            assert_eq!(microphone(label), PermissionResponse::Deny, "{label}");
        }
    }

    #[test]
    fn nothing_gets_the_camera_or_the_screen() {
        for kind in [PermissionKind::Camera, PermissionKind::DisplayCapture] {
            for label in ["main", "preview-1"] {
                assert_eq!(decide(label, kind), PermissionResponse::Deny, "{label}");
            }
        }
    }
}
