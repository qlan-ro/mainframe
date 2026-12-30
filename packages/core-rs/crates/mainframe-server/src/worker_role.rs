//! Whether this daemon is someone's personal worker rather than a project
//! workspace or a dedicated shared bot, both configured from the environment.

use std::path::{Path, PathBuf};

use mainframe_runtime::auth::gateway_key::{
    GATEWAY_KEY_FILE_ENV, GATEWAY_SOCKET_ENV, GatewayKey, GatewayKeyError,
};

const PROJECT_WORKER_VARS: [&str; 8] = [
    GATEWAY_KEY_FILE_ENV,
    GATEWAY_SOCKET_ENV,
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

/// How a project workspace's gateway reaches this daemon.
pub struct Gateway {
    pub key: GatewayKey,
    pub socket: PathBuf,
}

#[derive(Debug, thiserror::Error)]
pub enum GatewayError {
    #[error(transparent)]
    Key(#[from] GatewayKeyError),
    #[error("{GATEWAY_SOCKET_ENV} is not set")]
    NoSocket,
}

/// Fails unless both are usable, so the daemon never serves a workspace unguarded.
fn gateway(get: impl Fn(&str) -> Option<String>) -> Result<Option<Gateway>, GatewayError> {
    let (file, socket) = (get(GATEWAY_KEY_FILE_ENV), get(GATEWAY_SOCKET_ENV));
    if file.is_none() && socket.is_none() && get("MAINFRAME_WORKSPACE_ID").is_none() {
        return Ok(None);
    }
    let key = GatewayKey::load(Path::new(&file.unwrap_or_default()))?;
    let socket = socket.filter(|path| !path.is_empty());
    let socket = socket.ok_or(GatewayError::NoSocket)?.into();
    Ok(Some(Gateway { key, socket }))
}

pub fn gateway_from_env() -> Result<Option<Gateway>, GatewayError> {
    gateway(|name| std::env::var(name).ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_project_workspace_needs_a_gateway_and_never_starts_without_its_key_and_socket() {
        let with = |workspace: Option<&'static str>, file: Option<String>, socket: &'static str| {
            move |name: &str| match name {
                "MAINFRAME_WORKSPACE_ID" => workspace.map(str::to_owned),
                GATEWAY_KEY_FILE_ENV => file.clone(),
                GATEWAY_SOCKET_ENV => Some(socket.to_owned()),
                _ => None,
            }
        };
        let vars = |workspace: Option<&'static str>, file: Option<String>| {
            let all = with(workspace, file, "run/daemon.sock");
            move |name: &str| {
                all(name).filter(|_| workspace.is_some() || name != GATEWAY_SOCKET_ENV)
            }
        };
        assert!(gateway(vars(None, None)).unwrap().is_none());
        assert!(gateway(vars(Some("w1"), None)).is_err());
        assert!(gateway(vars(Some(""), None)).is_err());
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("gateway.key");
        let file = Some(path.display().to_string());
        assert!(gateway(vars(Some("w1"), file.clone())).is_err());
        assert!(gateway(vars(None, file.clone())).is_err());
        std::fs::write(&path, "ab".repeat(32)).unwrap();
        mainframe_runtime::fs::restrict_to_owner(&path).unwrap();
        assert!(gateway(with(Some("w1"), file.clone(), "")).is_err());
        assert!(gateway(with(None, None, "run/daemon.sock")).is_err());
        let found = gateway(vars(Some("w1"), file)).unwrap().unwrap();
        assert_eq!(found.socket, Path::new("run/daemon.sock"));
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
