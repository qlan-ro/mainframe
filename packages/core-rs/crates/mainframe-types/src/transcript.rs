use serde::Serialize;

/// Adapter-facing transcript lookup result. Not serialized directly — the
/// route wraps it into `TranscriptResolution` for the wire.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TranscriptLocation {
    Present(String),
    Missing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum TranscriptUnavailableReason {
    NeverStarted,
    TranscriptMissing,
}

/// Per-chat transcript resolution mirroring `TranscriptResolution` in
/// `packages/types/src/session-transcript.ts`. `Unknown` means the adapter
/// cannot determine the transcript's location at all — never confuse it with
/// `Unavailable`, whose reason is meaningful.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "kebab-case")]
pub enum TranscriptResolution {
    #[serde(rename_all = "camelCase")]
    Resolved { chat_id: String, path: String },
    #[serde(rename_all = "camelCase")]
    Unavailable {
        chat_id: String,
        reason: TranscriptUnavailableReason,
    },
    #[serde(rename_all = "camelCase")]
    Unknown { chat_id: String },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveTranscriptsResponse {
    pub resolutions: Vec<TranscriptResolution>,
}
