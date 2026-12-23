//! `mainframe://invite#…` links the system hands to the app. The link holds a
//! one-time secret, so it is never logged or put in an event: the window hears
//! that one arrived and takes it once.

use std::sync::{Mutex, PoisonError};

use tauri::{AppHandle, Emitter, Manager};

const OPENED_EVENT: &str = "app-link:opened";

/// A link can arrive before the window exists, so it waits here.
static WAITING: Mutex<Option<String>> = Mutex::new(None);

/// The invitation in `url`, rebuilt from its checked parts.
fn invitation(url: &url::Url) -> Option<String> {
    let secret = url.fragment()?;
    let plain = secret
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'));
    (url.scheme() == "mainframe"
        && url.host_str() == Some("invite")
        && matches!(url.path(), "" | "/")
        && url.query().is_none()
        && (20..=128).contains(&secret.len())
        && plain)
        .then(|| format!("mainframe://invite#{secret}"))
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn opened(app: &AppHandle, urls: &[url::Url]) {
    let Some(link) = urls.iter().find_map(invitation) else {
        tracing::warn!("ignored a link that is not an invitation");
        return;
    };
    *WAITING.lock().unwrap_or_else(PoisonError::into_inner) = Some(link);
    if let Err(error) = app.emit(OPENED_EVENT, ()) {
        tracing::warn!(%error, "could not announce an opened link");
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// The waiting invitation link, once.
#[tauri::command]
pub fn take_opened_link() -> Option<String> {
    WAITING
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .take()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_well_formed_invitation_gets_through() {
        let secret = "Ab3_-".repeat(8);
        let link = format!("mainframe://invite#{secret}");
        let parse = |raw: &str| invitation(&url::Url::parse(raw).unwrap());
        assert_eq!(parse(&link), Some(link.clone()));
        assert_eq!(parse(&format!("mainframe://invite/#{secret}")), Some(link));
        for bad in [
            "mainframe://invite".to_string(),
            "mainframe://invite#short".to_string(),
            format!("mainframe://settings#{secret}"),
            format!("mainframe://invite/x#{secret}"),
            format!("mainframe://invite?next=1#{secret}"),
            format!("https://invite/#{secret}"),
            format!("mainframe://invite#{secret}%20"),
            format!("mainframe://invite#{}", "a".repeat(129)),
        ] {
            assert_eq!(parse(&bad), None, "{bad}");
        }
    }
}
