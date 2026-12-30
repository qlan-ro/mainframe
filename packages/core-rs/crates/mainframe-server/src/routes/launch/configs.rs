//! What a folder can launch: its `launch.json`, or else what its own files offer.

use std::path::Path;

use axum::http::StatusCode;
use axum::response::Response;
use mainframe_launch::{detect_launches, parse_launch_config};
use mainframe_types::launch::LaunchConfiguration;

use super::load_project_env;
use crate::respond::fail;

pub(super) enum Unusable {
    /// Listed as no launches at all.
    Invalid,
    Refused(String),
}

impl Unusable {
    pub(super) fn response(self) -> Response {
        let reason = match self {
            Self::Invalid => "Invalid launch.json".to_owned(),
            Self::Refused(reason) => reason,
        };
        fail(StatusCode::BAD_REQUEST, reason)
    }
}

pub(super) async fn read(folder: &str) -> Result<Vec<LaunchConfiguration>, Unusable> {
    let root = Path::new(folder);
    let raw = match tokio::fs::read_to_string(root.join(".mainframe/launch.json")).await {
        Ok(raw) => raw,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(detect_launches(root).await);
        }
        Err(error) => {
            tracing::warn!(%error, "launch.json could not be read");
            return Err(Unusable::Invalid);
        }
    };
    let parsed = serde_json::from_str(&raw).map_err(|error| {
        tracing::warn!(%error, "invalid launch.json");
        Unusable::Invalid
    })?;
    let env = load_project_env(folder).await;
    match parse_launch_config(&parsed, &env) {
        Ok(config) => Ok(config.configurations),
        Err(error) => Err(Unusable::Refused(error.to_string())),
    }
}
