//! The `/api/plugins` listing entries for tracked panels and actions.

use mainframe_types::events::DaemonEvent;
use serde_json::{Value, json};

pub(super) fn panel_summary(event: &DaemonEvent) -> Option<Value> {
    if let DaemonEvent::PluginPanelRegistered {
        panel_id,
        zone,
        label,
        icon,
        ..
    } = event
    {
        Some(json!({ "panelId": panel_id, "zone": zone, "label": label, "icon": icon }))
    } else {
        None
    }
}

pub(super) fn action_summary(event: &DaemonEvent) -> Option<Value> {
    if let DaemonEvent::PluginActionRegistered {
        plugin_id,
        action_id,
        label,
        shortcut,
        icon,
    } = event
    {
        Some(json!({
            "id": action_id, "pluginId": plugin_id,
            "label": label, "shortcut": shortcut, "icon": icon,
        }))
    } else {
        None
    }
}
