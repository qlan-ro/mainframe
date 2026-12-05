use serde::{Deserialize, Serialize};

/// Mainframe's agent-capabilities extension, advertised in `initialize`'s
/// response under `_meta["_mainframe.dev"]`. Generic ACP clients see none of
/// these keys and degrade gracefully (spec: "option-only gates, no
/// queued-turn metadata").
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MainframeCapabilities {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rich_permission_answers: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub queued_prompts: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub retry_markers: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub heartbeat_interval_ms: Option<i64>,
    /// Whether `create_update` stamps [`super::ITEM_CREATED_META_KEY`] on an item's
    /// complete first frame — a client gates its strict
    /// accumulator mode on this rather than assuming it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub item_creation_markers: Option<bool>,
    /// Whether every successful `session/resume` reply is followed by
    /// exactly one `_mainframe.dev/replay_complete` for that session — a
    /// client stages a full replay off-screen only when
    /// this is advertised.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replay_complete: Option<bool>,
    /// When true, item streaming markers describe top-level text/thinking overlays; an absent/false marker means no overlay.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub authoritative_item_streaming: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision_cursors: Option<bool>,
    /// Whether a full `session/resume` replay sends tool results older than
    /// the newest containers as previews carrying the truncation marker, for
    /// a connection that opted in with [`REPLAY_RESULT_PREVIEWS_OPT_IN_KEY`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replay_result_previews: Option<bool>,
    /// Whether a `session/resume` replay can travel as
    /// `_mainframe.dev/replay_batch` notifications (zlib-deflated JSON in
    /// base64) for a connection that opted in with
    /// [`COMPRESSED_REPLAY_OPT_IN_KEY`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compressed_replay: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub windowed_history: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub history_search: Option<bool>,
    /// Whether `_mainframe.dev/history_around` is available.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub history_around: Option<bool>,
    /// Whether `history_around` honours `includeDescendants`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub history_around_descendants: Option<bool>,
    /// Whether `_mainframe.dev/history_trim` is available.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub history_trim: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lazy_tool_images: Option<bool>,
    /// Whether history responses (`history_page`, `history_around`,
    /// `subagent_history_page`) can carry their updates as binary WebSocket
    /// frames for a connection that opted in with
    /// [`BINARY_HISTORY_FRAMES_OPT_IN_KEY`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub binary_history_frames: Option<bool>,
    /// Present (`true`) only in the reply to an `initialize` that opted in
    /// with [`super::TURN_ROWS_OPT_IN_KEY`]: the facade then sends turn rows
    /// (`_mainframe.dev/turn_rows`, `_mainframe.dev/turn_update`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub turn_rows: Option<bool>,
}

/// The `initialize` request `_meta["_mainframe.dev"]` key a client sets to
/// `true` to opt into revision-versioned resume cursors. Absent
/// or `false` keeps the connection on item cursors only, even when
/// [`MainframeCapabilities::revision_cursors`] advertises
/// server support.
pub const REVISION_CURSORS_OPT_IN_KEY: &str = "revisionCursors";

/// The `initialize` request `_meta["_mainframe.dev"]` key a client sets to
/// `true` to receive replay result previews. Absent or
/// `false` keeps every replayed tool result full,
/// even when [`MainframeCapabilities::replay_result_previews`] advertises
/// server support.
pub const REPLAY_RESULT_PREVIEWS_OPT_IN_KEY: &str = "replayResultPreviews";

/// The `initialize` request `_meta["_mainframe.dev"]` key a client sets to
/// `true` to receive resume replays as compressed batches.
/// Absent or `false` keeps the per-update replay,
/// even when [`MainframeCapabilities::compressed_replay`] advertises server
/// support.
pub const COMPRESSED_REPLAY_OPT_IN_KEY: &str = "compressedReplay";

/// The `initialize` request `_meta["_mainframe.dev"]` key a client sets to
/// `true` to receive history responses with their compressed batches as
/// binary frames instead of base64 inside the JSON. Absent or `false` keeps
/// the `batches` (or `updates`) form exactly as it was.
pub const BINARY_HISTORY_FRAMES_OPT_IN_KEY: &str = "binaryHistoryFrames";

/// The replay boundary a revision-cursor `session/resume` reply returns and
/// the `_mainframe.dev/cursor` notification advances. `epoch`
/// identifies the log generation — `TranscriptCleared`, `Resync`,
/// compaction, and a tool-call vanish each rotate it, which invalidates
/// every cursor from the prior epoch. `revision` is the daemon's monotonic
/// per-chat counter. Mirrors `packages/types/src/acp/extensions.ts`'
/// `RevisionCursorSchema`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RevisionCursor {
    pub epoch: String,
    pub revision: u64,
}

/// `_mainframe.dev/cursor`'s params: the replay boundary a
/// reconnecting client now holds every change through. Rides the
/// per-session throttle FIFO after the frames of the display revision it
/// describes, so receiving it means the client holds every change up to
/// and including `revision`. Sent only to connections that opted into
/// revision cursors via [`REVISION_CURSORS_OPT_IN_KEY`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CursorParams {
    pub session_id: String,
    pub epoch: String,
    pub revision: u64,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn capabilities_omit_all_absent_fields() {
        let caps = MainframeCapabilities {
            rich_permission_answers: None,
            queued_prompts: None,
            retry_markers: None,
            heartbeat_interval_ms: None,
            item_creation_markers: None,
            replay_complete: None,
            authoritative_item_streaming: None,
            revision_cursors: None,
            replay_result_previews: None,
            compressed_replay: None,
            windowed_history: None,
            history_search: None,
            history_around: None,
            history_around_descendants: None,
            history_trim: None,
            lazy_tool_images: None,
            binary_history_frames: None,
            turn_rows: None,
        };
        assert_eq!(serde_json::to_value(caps).unwrap(), json!({}));
    }

    #[test]
    fn authoritative_streaming_is_optional_and_preserves_explicit_booleans() {
        let absent: MainframeCapabilities = serde_json::from_value(json!({})).unwrap();
        assert_eq!(absent.authoritative_item_streaming, None);
        for value in [true, false] {
            let wire = json!({ "authoritativeItemStreaming": value });
            let caps: MainframeCapabilities = serde_json::from_value(wire.clone()).unwrap();
            assert_eq!(caps.authoritative_item_streaming, Some(value));
            assert_eq!(serde_json::to_value(caps).unwrap(), wire);
        }
    }
}
