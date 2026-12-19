//! Validating `session/prompt`, `session/cancel` and `$/cancel_request`
//! params. A prompt that fails here is never inserted.

use mainframe_types::acp::extensions::{MAINFRAME_META_NAMESPACE, PromptSendMeta};
use mainframe_types::acp::jsonrpc::{JsonRpcErrorObject, RequestId};
use mainframe_types::acp::prompt::{
    CancelRequestNotification, IDEMPOTENCY_KEY_MAX_CHARS, PromptRequest,
};
use mainframe_types::acp::session::CancelSessionNotification;
use mainframe_types::content::{LeafContent, prompt_text};
use mainframe_types::turn_context::TURN_CONTEXT_MAX_BYTES;
use serde_json::Value;

use crate::rpc::invalid_params;

/// A valid `session/prompt`: the text the agent receives, the blocks its
/// user message keeps, and the Mainframe send context. The idempotency key
/// is never echoed back.
#[derive(Debug, Clone, PartialEq)]
pub struct ParsedPrompt {
    pub session_id: String,
    pub text: String,
    /// Text and resource links in prompt order, adjacent text joined.
    pub content: Vec<LeafContent>,
    pub idempotency_key: Option<String>,
    pub send: PromptSendMeta,
    /// The command the first text block names, listed or not.
    pub slash: Option<super::slash::SlashInvocation>,
}

pub fn parse_prompt(params: Option<Value>) -> Result<ParsedPrompt, JsonRpcErrorObject> {
    let params = params.ok_or_else(|| invalid_params("session/prompt requires params"))?;
    let request: PromptRequest =
        serde_json::from_value(params).map_err(|error| invalid_params(&error.to_string()))?;
    if let Some(key) = &request.idempotency_key
        && !(1..=IDEMPOTENCY_KEY_MAX_CHARS).contains(&key.chars().count())
    {
        return Err(invalid_params("idempotencyKey must be 1 to 255 characters"));
    }
    if request.prompt.is_empty() {
        return Err(invalid_params(
            "prompt must hold at least one content block",
        ));
    }
    let send = send_meta(request.meta.as_ref())?;
    if send
        .turn_context
        .as_ref()
        .is_some_and(|context| context.is_too_large())
    {
        return Err(invalid_params(&format!(
            "turnContext must be at most {TURN_CONTEXT_MAX_BYTES} bytes"
        )));
    }
    if let Some(problem) = send
        .turn_context
        .as_ref()
        .and_then(|context| context.file_reference.as_ref())
        .and_then(|reference| reference.problem())
    {
        return Err(invalid_params(problem));
    }
    let content = super::content::parse(&request.prompt)?;
    let text = prompt_text(&content);
    if text.trim().is_empty() && send.attachment_ids.as_ref().is_none_or(Vec::is_empty) {
        return Err(invalid_params("prompt has no text"));
    }
    Ok(ParsedPrompt {
        session_id: request.session_id,
        text,
        content,
        idempotency_key: request.idempotency_key,
        send,
        slash: super::slash::invocation(&request.prompt),
    })
}

/// The session a `session/cancel` names. A malformed one is dropped: a
/// notification gets no reply.
pub fn parse_cancel(params: Option<Value>) -> Option<String> {
    let note: CancelSessionNotification = serde_json::from_value(params?).ok()?;
    Some(note.session_id)
}

/// The request a `$/cancel_request` names. A malformed one is dropped.
pub fn parse_cancel_request(params: Option<Value>) -> Option<RequestId> {
    let note: CancelRequestNotification = serde_json::from_value(params?).ok()?;
    Some(note.request_id)
}

/// A plain ACP peer sends no Mainframe context; one that does must send it
/// well formed, or a delivery preference could be silently ignored.
fn send_meta(meta: Option<&Value>) -> Result<PromptSendMeta, JsonRpcErrorObject> {
    let Some(context) = meta
        .and_then(|meta| meta.get(MAINFRAME_META_NAMESPACE))
        .filter(|context| !context.is_null())
    else {
        return Ok(PromptSendMeta::default());
    };
    serde_json::from_value(context.clone())
        .map_err(|error| invalid_params(&format!("_meta[\"{MAINFRAME_META_NAMESPACE}\"]: {error}")))
}
