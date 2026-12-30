use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LaunchProcessStatus {
    Stopped,
    Starting,
    Running,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchConfiguration {
    pub name: String,
    pub runtime_executable: String,
    pub runtime_args: Vec<String>,
    pub port: Option<i64>,
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub env: Option<HashMap<String, String>>,
    /// Set for one the project's own files offer, without a `launch.json`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<LaunchSource>,
}

/// Where a launch that nobody configured was found.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchSource {
    /// `package.json`, or the compose file's name.
    pub file: String,
    /// The script or service as the file calls it.
    pub title: String,
    /// The package's folder below the project, where it runs. Absent at the root.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    /// A service, or a script that keeps something running: listed before the others.
    pub start: bool,
}

/// A port of launch `name`, in the folder it runs in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchPort {
    pub project_id: String,
    pub effective_path: String,
    pub name: String,
    pub port: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LaunchConfig {
    pub version: String,
    pub configurations: Vec<LaunchConfiguration>,
}
