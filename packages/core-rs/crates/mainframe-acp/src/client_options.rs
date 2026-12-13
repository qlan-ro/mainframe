//! The Mainframe extensions a client opted into, read from its `initialize`
//! request's `capabilities._meta["_mainframe.dev"]`. Read once per
//! successful `initialize` and applied as a whole, so a repeated handshake
//! replaces every choice of the one before it.

use mainframe_types::acp::extensions::{
    BINARY_HISTORY_FRAMES_OPT_IN_KEY, COMPRESSED_REPLAY_OPT_IN_KEY, HEARTBEAT_OPT_IN_KEY,
    LAZY_TOOL_IMAGES_OPT_IN_KEY, MAINFRAME_META_NAMESPACE, REPLAY_RESULT_PREVIEWS_OPT_IN_KEY,
    REVISION_CURSORS_OPT_IN_KEY, TURN_ROWS_OPT_IN_KEY, WINDOWED_HISTORY_OPT_IN_KEY,
};
use serde_json::Value;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ClientOptions {
    pub revision_cursors: bool,
    pub replay_result_previews: bool,
    pub compressed_replay: bool,
    /// Windowed history resumes against revision cursors, so it needs both.
    pub windowed_history: bool,
    pub binary_history_frames: bool,
    pub turn_rows: bool,
    pub lazy_tool_images: bool,
    pub heartbeat: bool,
}

impl ClientOptions {
    /// Absent, non-boolean or `false` entries all read as not opted in.
    pub fn from_initialize(params: &Value) -> Self {
        let namespace = params
            .get("capabilities")
            .and_then(|capabilities| capabilities.get("_meta"))
            .and_then(|meta| meta.get(MAINFRAME_META_NAMESPACE));
        let on = |key: &str| {
            namespace
                .and_then(|ns| ns.get(key))
                .and_then(Value::as_bool)
                .unwrap_or(false)
        };
        let revision_cursors = on(REVISION_CURSORS_OPT_IN_KEY);
        Self {
            revision_cursors,
            replay_result_previews: on(REPLAY_RESULT_PREVIEWS_OPT_IN_KEY),
            compressed_replay: on(COMPRESSED_REPLAY_OPT_IN_KEY),
            windowed_history: revision_cursors && on(WINDOWED_HISTORY_OPT_IN_KEY),
            binary_history_frames: on(BINARY_HISTORY_FRAMES_OPT_IN_KEY),
            turn_rows: on(TURN_ROWS_OPT_IN_KEY),
            lazy_tool_images: on(LAZY_TOOL_IMAGES_OPT_IN_KEY),
            heartbeat: on(HEARTBEAT_OPT_IN_KEY),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn opt_ins_are_read_from_the_client_capabilities_meta_only() {
        let standard = json!({"capabilities": {"_meta": {"_mainframe.dev": {
            "revisionCursors": true, "windowedHistory": true, "heartbeat": true
        }}}});
        let request_meta = json!({"_meta": {"_mainframe.dev": {"revisionCursors": true}}});
        let options = ClientOptions::from_initialize(&standard);
        assert!(options.revision_cursors && options.windowed_history && options.heartbeat);
        assert!(!options.turn_rows);
        assert_eq!(
            ClientOptions::from_initialize(&request_meta),
            ClientOptions::default()
        );
    }

    #[test]
    fn windowed_history_needs_revision_cursors_too() {
        let alone =
            json!({"capabilities": {"_meta": {"_mainframe.dev": {"windowedHistory": true}}}});
        assert!(!ClientOptions::from_initialize(&alone).windowed_history);
    }
}
