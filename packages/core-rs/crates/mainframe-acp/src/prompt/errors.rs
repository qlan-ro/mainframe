//! The errors a `session/prompt` can end with. Each one means the prompt was
//! not inserted; a failure after insertion is reported through the session's
//! state instead.

use mainframe_types::acp::extensions::{
    MAINFRAME_META_NAMESPACE, PromptCancelled, PromptDraft, PromptFailure, PromptWithdrawal,
};
use mainframe_types::acp::jsonrpc::{JsonRpcErrorObject, error_codes};
use mainframe_types::acp::prompt::PROMPT_REFUSED;
use serde_json::json;

/// `-32800`: withdrawn before insertion, so the client keeps it as a draft:
/// `draft` when the queue held it, else the text it sent.
pub fn prompt_cancelled(
    withdrawn: PromptWithdrawal,
    draft: Option<PromptDraft>,
) -> JsonRpcErrorObject {
    let cancelled = PromptCancelled { withdrawn, draft };
    JsonRpcErrorObject {
        code: error_codes::REQUEST_CANCELLED,
        message: "Prompt cancelled before it was inserted".into(),
        data: Some(json!({ MAINFRAME_META_NAMESPACE: cancelled })),
    }
}

/// Refused before insertion by the daemon or its provider. A generic client
/// shows `message`; Mainframe's reads the remedy and delivery certainty.
pub fn prompt_refused(failure: PromptFailure) -> JsonRpcErrorObject {
    JsonRpcErrorObject {
        code: PROMPT_REFUSED,
        message: failure.reason.clone(),
        data: Some(json!({ MAINFRAME_META_NAMESPACE: failure })),
    }
}
