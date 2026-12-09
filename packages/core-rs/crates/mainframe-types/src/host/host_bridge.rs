//! The canonical, type-only renderer→host contract. Only the **data** shapes are
//! defined here (Bounds, InspectResult, RegionSelectResult, TerminalOpts,
//! PreviewOpts). The `HostBridge` interface and the handle interfaces
//! (`TerminalHandle`, `PreviewHandle`, `TerminalHandlers`) are async/callback
//! renderer↔host contracts implemented per shell (Tauri/Electron in JS + Rust) and
//! are not daemon-consumed — they have no Rust types.
// HostBridge / TerminalHandle / PreviewHandle / TerminalHandlers are
// behavioral bridge interfaces (Promise-returning methods, DOM handles, callbacks),
// not serde data; they live in the desktop shells, not this crate.

use serde::{Deserialize, Serialize};

pub use super::daemon_target::DaemonMeta;
pub use super::host_contract::{
    AppInfo, DaemonStatus, LogLevel, Platform, PresenceState, Region, UpdateStatus,
};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Bounds {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectResult {
    pub tab_id: String,
    pub selector: Option<String>,
    pub rect: Option<Bounds>,
    pub viewport: Option<Bounds>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegionSelectResult {
    pub tab_id: String,
    /// Selected region in webview-viewport CSS px, or null when cancelled.
    pub region: Option<Region>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TerminalOpts {
    pub id: String,
    pub cwd: String,
    pub cols: i64,
    pub rows: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PreviewDevice {
    Desktop,
    Mobile,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PreviewOpts {
    /// Selects the persistent session partition (Electron).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_id: Option<String>,
    /// Initial frame; the renderer toggles it via handle.setDevice.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device: Option<PreviewDevice>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preview_opts_omits_absent_and_round_trips_device() {
        assert_eq!(
            serde_json::to_string(&PreviewOpts::default()).unwrap(),
            "{}"
        );
        let json = r#"{"device":"mobile"}"#;
        let o: PreviewOpts = serde_json::from_str(json).unwrap();
        assert_eq!(o.device, Some(PreviewDevice::Mobile));
        assert_eq!(serde_json::to_string(&o).unwrap(), json);
    }
}
