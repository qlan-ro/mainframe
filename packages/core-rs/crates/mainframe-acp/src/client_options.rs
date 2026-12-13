//! The Mainframe extensions a client opted into, read from its `initialize`
//! request's `capabilities._meta["_mainframe.dev"]`. Read once per
//! successful `initialize` and applied as a whole, so a repeated handshake
//! replaces every choice of the one before it.

use mainframe_types::acp::extensions::{
    BINARY_HISTORY_FRAMES_OPT_IN_KEY, COMPACTION_PROGRESS_OPT_IN_KEY, COMPRESSED_REPLAY_OPT_IN_KEY,
    HEARTBEAT_OPT_IN_KEY, LAZY_TOOL_IMAGES_OPT_IN_KEY, MAINFRAME_META_NAMESPACE,
    QUEUED_PROMPTS_OPT_IN_KEY, REPLAY_RESULT_PREVIEWS_OPT_IN_KEY, RESYNC_OPT_IN_KEY,
    RETRY_MARKERS_OPT_IN_KEY, REVISION_CURSORS_OPT_IN_KEY, TRANSCRIPT_CLEARED_OPT_IN_KEY,
    TURN_ROWS_OPT_IN_KEY, WINDOWED_HISTORY_OPT_IN_KEY,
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
    pub queued_prompts: bool,
    pub retry_markers: bool,
    pub compaction_progress: bool,
    pub resync: bool,
    pub transcript_cleared: bool,
    /// The standard `capabilities.elicitation.form`: questions go out as
    /// `elicitation/create` forms instead of a permission request.
    pub elicitation_form: bool,
}

/// A `_mainframe.dev/*` notification the daemon sends unasked, which only a
/// connection that opted into it receives.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OptInNotification {
    QueueState,
    RetryStatus,
    Compaction,
    Resync,
    TranscriptCleared,
}

impl OptInNotification {
    /// The notification family, for logs.
    pub fn label(self) -> &'static str {
        match self {
            Self::QueueState => "queue_state",
            Self::RetryStatus => "retry_status",
            Self::Compaction => "compaction",
            Self::Resync => "resync",
            Self::TranscriptCleared => "transcript_cleared",
        }
    }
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
        let elicitation_form = params
            .pointer("/capabilities/elicitation/form")
            .is_some_and(Value::is_object);
        Self {
            revision_cursors,
            replay_result_previews: on(REPLAY_RESULT_PREVIEWS_OPT_IN_KEY),
            compressed_replay: on(COMPRESSED_REPLAY_OPT_IN_KEY),
            windowed_history: revision_cursors && on(WINDOWED_HISTORY_OPT_IN_KEY),
            binary_history_frames: on(BINARY_HISTORY_FRAMES_OPT_IN_KEY),
            turn_rows: on(TURN_ROWS_OPT_IN_KEY),
            lazy_tool_images: on(LAZY_TOOL_IMAGES_OPT_IN_KEY),
            heartbeat: on(HEARTBEAT_OPT_IN_KEY),
            queued_prompts: on(QUEUED_PROMPTS_OPT_IN_KEY),
            retry_markers: on(RETRY_MARKERS_OPT_IN_KEY),
            compaction_progress: on(COMPACTION_PROGRESS_OPT_IN_KEY),
            resync: on(RESYNC_OPT_IN_KEY),
            transcript_cleared: on(TRANSCRIPT_CLEARED_OPT_IN_KEY),
            elicitation_form,
        }
    }

    pub fn wants(&self, notification: OptInNotification) -> bool {
        match notification {
            OptInNotification::QueueState => self.queued_prompts,
            OptInNotification::RetryStatus => self.retry_markers,
            OptInNotification::Compaction => self.compaction_progress,
            OptInNotification::Resync => self.resync,
            OptInNotification::TranscriptCleared => self.transcript_cleared,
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
    fn form_elicitation_is_the_standard_capability_and_only_as_an_object() {
        for (capabilities, form) in [
            (json!({"elicitation": {"form": {}}}), true),
            (json!({"elicitation": {"form": null, "url": {}}}), false),
            (json!({"elicitation": {}}), false),
            (
                json!({"_meta": {"_mainframe.dev": {"elicitation": {"form": {}}}}}),
                false,
            ),
        ] {
            let options = ClientOptions::from_initialize(&json!({ "capabilities": capabilities }));
            assert_eq!(options.elicitation_form, form, "{capabilities}");
        }
    }

    #[test]
    fn each_notification_needs_its_own_key() {
        let keys = [
            (OptInNotification::QueueState, "queuedPrompts"),
            (OptInNotification::RetryStatus, "retryMarkers"),
            (OptInNotification::Compaction, "compactionProgress"),
            (OptInNotification::Resync, "resync"),
            (OptInNotification::TranscriptCleared, "transcriptCleared"),
        ];
        let heartbeat_only =
            ClientOptions::from_initialize(&json!({"capabilities": {"_meta": {"_mainframe.dev": {
                "heartbeat": true, "revisionCursors": true, "turnRows": true
            }}}}));
        for (notification, key) in keys {
            assert!(
                !heartbeat_only.wants(notification),
                "{key}: off without its key"
            );
            let options = ClientOptions::from_initialize(
                &json!({"capabilities": {"_meta": {"_mainframe.dev": {key: true}}}}),
            );
            let others = keys.iter().filter(|(other, _)| *other != notification);
            assert!(options.wants(notification), "{key}: on with its key");
            assert!(
                others.clone().all(|(other, _)| !options.wants(*other)),
                "{key}: only its own"
            );
        }
    }

    #[test]
    fn windowed_history_needs_revision_cursors_too() {
        let alone =
            json!({"capabilities": {"_meta": {"_mainframe.dev": {"windowedHistory": true}}}});
        assert!(!ClientOptions::from_initialize(&alone).windowed_history);
    }
}
