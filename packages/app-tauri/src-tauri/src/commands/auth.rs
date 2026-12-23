/// Auth token commands.
///
/// Reads the daemon auth secret from `~/.mainframe/config.json` (the same
/// location the daemon writes it via `ensureAuthSecret()` in config.ts).
/// The renderer uses this to authenticate WebSocket connections.
use std::path::PathBuf;

use hmac::{Hmac, KeyInit, Mac};
use sha2::Sha256;

/// Must equal `PURPOSE` in `mainframe-runtime/src/auth/local_voice.rs`.
const LOCAL_VOICE_PURPOSE: &[u8] = b"mainframe-local-voice-v1";

/// Returns the daemon auth secret from the data directory config.
///
/// Returns `None` when:
/// - The config file does not exist yet (daemon not started).
/// - The `authSecret` field is absent (daemon runs without auth).
/// - The file is unreadable or invalid JSON.
#[tauri::command]
pub fn get_auth_token(data_dir: Option<String>) -> Option<String> {
    let config_path = resolve_config_path(data_dir);
    read_auth_secret(&config_path)
}

/// The bearer token this Mac's daemon asks for before it serves voice.
///
/// Only the app's own window gets it. Preview tabs show arbitrary pages, and
/// voice spends the person's money.
#[tauri::command]
pub fn get_local_voice_token(webview: tauri::Webview) -> Option<String> {
    if webview.label() != "main" {
        tracing::warn!(label = webview.label(), "voice token refused to a webview");
        return None;
    }
    auth_secret().as_deref().and_then(local_voice_token)
}

/// The daemon prefers `AUTH_TOKEN_SECRET`, and it inherits this process's environment.
fn auth_secret() -> Option<String> {
    let usable = |secret: &String| !secret.is_empty();
    std::env::var("AUTH_TOKEN_SECRET")
        .ok()
        .filter(usable)
        .or_else(|| read_auth_secret(&resolve_config_path(None)).filter(usable))
}

fn local_voice_token(secret: &str) -> Option<String> {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).ok()?;
    mac.update(LOCAL_VOICE_PURPOSE);
    Some(hex::encode(mac.finalize().into_bytes()))
}

fn resolve_config_path(data_dir: Option<String>) -> PathBuf {
    let dir = data_dir
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var("MAINFRAME_DATA_DIR")
                .ok()
                .map(PathBuf::from)
        })
        .unwrap_or_else(|| {
            dirs::home_dir()
                .unwrap_or_else(|| PathBuf::from("/tmp"))
                .join(".mainframe")
        });
    dir.join("config.json")
}

fn read_auth_secret(config_path: &PathBuf) -> Option<String> {
    let content = std::fs::read_to_string(config_path)
        .map_err(|e| {
            tracing::debug!(path = %config_path.display(), err = %e, "config.json not readable");
        })
        .ok()?;

    let value: serde_json::Value = serde_json::from_str(&content)
        .map_err(|e| {
            tracing::warn!(path = %config_path.display(), err = %e, "config.json parse failed");
        })
        .ok()?;

    value
        .get("authSecret")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The daemon's own test pins the same pair.
    #[test]
    fn the_voice_token_is_the_one_the_daemon_accepts() {
        assert_eq!(
            local_voice_token("test-secret").as_deref(),
            Some("524046cbdeaf368ac9f869795b84005e389899e15bcc5295db211b060feec5a9")
        );
    }
}
