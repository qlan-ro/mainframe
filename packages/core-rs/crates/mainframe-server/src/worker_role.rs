//! Whether this daemon is someone's personal worker rather than a project
//! workspace or a dedicated shared bot, both configured from the environment.

use std::path::Path;

use mainframe_runtime::auth::gateway_key::{GATEWAY_KEY_FILE_ENV, GatewayKey, GatewayKeyError};

const PROJECT_WORKER_VARS: [&str; 7] = [
    GATEWAY_KEY_FILE_ENV,
    "MAINFRAME_WORKSPACE_ID",
    "MAINFRAME_QUEUE_CLOUD_URL",
    "MAINFRAME_WORKER_PROJECT_ID",
    "MAINFRAME_WORKER_ID",
    "MAINFRAME_SHARED_BOT_ID",
    "MAINFRAME_SHARED_PROJECT_ID",
];

/// `true` only when no project worker variable is set, even a partial one.
pub fn is_personal_worker(get: impl Fn(&str) -> Option<String>) -> bool {
    PROJECT_WORKER_VARS
        .iter()
        .all(|name| get(name).is_none_or(|value| value.trim().is_empty()))
}

#[must_use]
pub fn personal_worker_from_env() -> bool {
    is_personal_worker(|name| std::env::var(name).ok())
}

/// Fails without a usable file, so the daemon never serves a workspace unguarded.
fn gateway_key(
    get: impl Fn(&str) -> Option<String>,
) -> Result<Option<GatewayKey>, GatewayKeyError> {
    let file = get(GATEWAY_KEY_FILE_ENV);
    if file.is_none() && get("MAINFRAME_WORKSPACE_ID").is_none() {
        return Ok(None);
    }
    GatewayKey::load(Path::new(&file.unwrap_or_default())).map(Some)
}

pub fn gateway_key_from_env() -> Result<Option<GatewayKey>, GatewayKeyError> {
    gateway_key(|name| std::env::var(name).ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_project_workspace_needs_a_gateway_key_and_never_starts_without_one() {
        let vars = |workspace: Option<&'static str>, file: Option<String>| {
            move |name: &str| match name {
                "MAINFRAME_WORKSPACE_ID" => workspace.map(str::to_owned),
                GATEWAY_KEY_FILE_ENV => file.clone(),
                _ => None,
            }
        };
        assert!(gateway_key(vars(None, None)).unwrap().is_none());
        assert!(gateway_key(vars(Some("w1"), None)).is_err());
        assert!(gateway_key(vars(Some(""), None)).is_err());
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gateway.key");
        let file = Some(path.display().to_string());
        assert!(gateway_key(vars(Some("w1"), file.clone())).is_err());
        assert!(gateway_key(vars(None, file.clone())).is_err());
        std::fs::write(&path, "ab".repeat(32)).unwrap();
        mainframe_runtime::fs::restrict_to_owner(&path).unwrap();
        assert!(gateway_key(vars(Some("w1"), file)).unwrap().is_some());
    }

    #[test]
    fn any_project_worker_variable_makes_the_daemon_a_project_worker() {
        assert!(is_personal_worker(|_| None));
        assert!(is_personal_worker(|_| Some(" ".into())));
        for var in PROJECT_WORKER_VARS {
            let set = |name: &str| (name == var).then(|| "w1".to_owned());
            assert!(!is_personal_worker(set), "{var}");
        }
    }
}
