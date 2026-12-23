//! `mainframe://invite#…` links the system hands to the app. The link holds a
//! one-time secret, so it is never logged or put in an event: the window hears
//! that one arrived and takes it once.

use std::sync::{Mutex, PoisonError};

use tauri::{AppHandle, Emitter, Manager};

const OPENED_EVENT: &str = "app-link:opened";

/// Cloud's token and the inviter's secret are each 32 bytes in base64.
const PART: usize = 43;

/// A link can arrive before the window exists, so it waits here.
static WAITING: Mutex<Option<String>> = Mutex::new(None);

/// The invitation in `url`, rebuilt from its checked parts.
fn invitation(url: &url::Url) -> Option<String> {
    let (token, secret) = url.fragment()?.split_once('.')?;
    let plain = |part: &str| {
        part.len() == PART
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
    };
    (url.scheme() == "mainframe"
        && url.host_str() == Some("invite")
        && matches!(url.path(), "" | "/")
        && url.query().is_none()
        && plain(token)
        && plain(secret))
    .then(|| format!("mainframe://invite#{token}.{secret}"))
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
        let half = format!("{}xyz", "Ab3_-".repeat(8));
        let secret = format!("{half}.{half}");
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
            format!("mainframe://invite#{half}"),
            format!("mainframe://invite#{half}.short"),
            format!("mainframe://invite#{secret}.{half}"),
        ] {
            assert_eq!(parse(&bad), None, "{bad}");
        }
    }
}
