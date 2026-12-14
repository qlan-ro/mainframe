//! Round trips every vendored ACP v2 fixture under `tests/fixtures/acp/`
//! through its `mainframe_types::acp` type, chosen by file name.

use serde_json::Value;

use super::golden::{assert_no_failures, fixture_files, roundtrip_as};
use mainframe_types::acp::elicitation::{CreateElicitationResponse, FormElicitationRequest};
use mainframe_types::acp::extensions::{
    CompactionParams, CursorParams, HeartbeatParams, HistoryAroundParams, HistoryAroundResult,
    HistoryPageParams, HistoryPageResult, HistorySearchParams, HistorySearchResult, HistoryState,
    HistoryTrimParams, HistoryWindow, ItemMeta, MainframeCapabilities, PromptCancelled,
    PromptCapabilitiesMeta, PromptSendMeta, QueueStateParams, ReplayBatchParams, ResyncParams,
    RetryMarker, RetryStatusParams, RichPermissionAnswer, SessionDetachParams, StructuredDiff,
    TranscriptClearedParams, TruncationMarker, TurnRowsParams, TurnUpdateParams, UsageMeta,
};
use mainframe_types::acp::jsonrpc::{JsonRpcNotification, JsonRpcRequest, JsonRpcResponse};
use mainframe_types::acp::permission::{RequestPermissionRequest, RequestPermissionResponse};
use mainframe_types::acp::prompt::CancelRequestNotification;
use mainframe_types::acp::session::{
    CancelSessionNotification, DeleteSessionRequest, DeleteSessionResponse, InitializeRequest,
    InitializeResponse, NewSessionRequest, NewSessionResponse, PromptRequest, PromptResponse,
    ResumeSessionRequest, ResumeSessionResponse, SetSessionTitleRequest, SetSessionTitleResponse,
};
use mainframe_types::acp::update::UpdateSessionNotification;

type Check = fn(&Value) -> Result<(), String>;

/// The `_mainframe.dev/*` notifications, by name before `.notification.json`.
const NOTIFICATIONS: &[&str] = &[
    "queue-state",
    "transcript-cleared",
    "session-detach",
    "resync",
    "replay-batch",
    "compaction",
    "retry-status",
    "heartbeat",
    "cursor",
];

/// Checked before `PREFIXES`, which would otherwise claim some of these names.
const EXACT: &[(&str, Check)] = &[
    ("queue-state.params.json", roundtrip_as::<QueueStateParams>),
    (
        "transcript-cleared.params.json",
        roundtrip_as::<TranscriptClearedParams>,
    ),
    (
        "session-detach.params.json",
        roundtrip_as::<SessionDetachParams>,
    ),
    ("resync.params.json", roundtrip_as::<ResyncParams>),
    (
        "replay-batch.params.json",
        roundtrip_as::<ReplayBatchParams>,
    ),
    ("compaction.params.json", roundtrip_as::<CompactionParams>),
    (
        "retry-status.params.json",
        roundtrip_as::<RetryStatusParams>,
    ),
    ("heartbeat.params.json", roundtrip_as::<HeartbeatParams>),
    ("cursor.params.json", roundtrip_as::<CursorParams>),
    ("turn-rows.params.json", roundtrip_as::<TurnRowsParams>),
    ("turn-update.params.json", roundtrip_as::<TurnUpdateParams>),
    ("history-window.json", roundtrip_as::<HistoryWindow>),
    ("history-window.turns.json", roundtrip_as::<HistoryWindow>),
    ("history-state.json", roundtrip_as::<HistoryState>),
    (
        "history-page.params.json",
        roundtrip_as::<HistoryPageParams>,
    ),
    (
        "history-page-turns.params.json",
        roundtrip_as::<HistoryPageParams>,
    ),
    (
        "history-around.params.json",
        roundtrip_as::<HistoryAroundParams>,
    ),
    (
        "history-trim.params.json",
        roundtrip_as::<HistoryTrimParams>,
    ),
    (
        "history-search.params.json",
        roundtrip_as::<HistorySearchParams>,
    ),
    (
        "history-search.result.json",
        roundtrip_as::<HistorySearchResult>,
    ),
];

const PREFIXES: &[(&str, Check)] = &[
    ("history-page.", roundtrip_as::<HistoryPageResult>),
    ("history-around.", roundtrip_as::<HistoryAroundResult>),
    (
        "extensions.capabilities",
        roundtrip_as::<MainframeCapabilities>,
    ),
    ("extensions.usage-meta", roundtrip_as::<UsageMeta>),
    ("extensions.retry-marker", roundtrip_as::<RetryMarker>),
    ("extensions.item-meta", roundtrip_as::<ItemMeta>),
    (
        "extensions.prompt-send-meta",
        roundtrip_as::<PromptSendMeta>,
    ),
    (
        "extensions.prompt-cancelled",
        roundtrip_as::<PromptCancelled>,
    ),
    (
        "extensions.prompt-capabilities",
        roundtrip_as::<PromptCapabilitiesMeta>,
    ),
    (
        "extensions.rich-permission-answer",
        roundtrip_as::<RichPermissionAnswer>,
    ),
    ("extensions.structured-diff", roundtrip_as::<StructuredDiff>),
    (
        "extensions.truncation-marker",
        roundtrip_as::<TruncationMarker>,
    ),
    ("jsonrpc-request.", roundtrip_as::<JsonRpcRequest>),
    ("jsonrpc-response.", roundtrip_as::<JsonRpcResponse>),
    ("jsonrpc-notification.", roundtrip_as::<JsonRpcNotification>),
    ("initialize.request", roundtrip_as::<InitializeRequest>),
    ("initialize.response", roundtrip_as::<InitializeResponse>),
    ("session-new.request", roundtrip_as::<NewSessionRequest>),
    ("session-new.response", roundtrip_as::<NewSessionResponse>),
    ("session-prompt.request", roundtrip_as::<PromptRequest>),
    ("session-prompt.response", roundtrip_as::<PromptResponse>),
    (
        "session-cancel.notification",
        roundtrip_as::<CancelSessionNotification>,
    ),
    (
        "cancel-request.notification",
        roundtrip_as::<CancelRequestNotification>,
    ),
    (
        "session-resume.request",
        roundtrip_as::<ResumeSessionRequest>,
    ),
    (
        "session-resume.response",
        roundtrip_as::<ResumeSessionResponse>,
    ),
    (
        "session-set-title.request",
        roundtrip_as::<SetSessionTitleRequest>,
    ),
    (
        "session-set-title.response",
        roundtrip_as::<SetSessionTitleResponse>,
    ),
    (
        "session-delete.request",
        roundtrip_as::<DeleteSessionRequest>,
    ),
    (
        "session-delete.response",
        roundtrip_as::<DeleteSessionResponse>,
    ),
    ("session-update.", roundtrip_as::<UpdateSessionNotification>),
    (
        "permission.request",
        roundtrip_as::<RequestPermissionRequest>,
    ),
    (
        "permission.response",
        roundtrip_as::<RequestPermissionResponse>,
    ),
    (
        "elicitation.form-request",
        roundtrip_as::<FormElicitationRequest>,
    ),
    (
        "elicitation.response",
        roundtrip_as::<CreateElicitationResponse>,
    ),
];

fn check_for(name: &str) -> Option<Check> {
    let notification = name
        .strip_suffix(".notification.json")
        .is_some_and(|kind| NOTIFICATIONS.contains(&kind));
    if let Some((_, check)) = EXACT.iter().find(|(exact, _)| *exact == name) {
        Some(*check)
    } else if notification {
        Some(roundtrip_as::<JsonRpcNotification>)
    } else {
        PREFIXES
            .iter()
            .find(|(prefix, _)| name.starts_with(prefix))
            .map(|(_, check)| *check)
    }
}

#[test]
fn every_acp_fixture_round_trips() {
    let files = fixture_files("tests/fixtures/acp", "");
    let mut failures = Vec::new();
    for (name, body) in &files {
        let result = check_for(name).map_or_else(|| Err("no dispatch arm".into()), |c| c(body));
        if let Err(reason) = result {
            failures.push(format!("{name}: {reason}"));
        }
    }
    assert_no_failures("acp", files.len(), &failures);
}
