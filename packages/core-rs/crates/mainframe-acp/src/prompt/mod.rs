//! `session/prompt`, `session/cancel` and `$/cancel_request` under the ACP v2
//! prompt lifecycle: request validation, the text the agent receives, the
//! error objects, and the [`PromptLedger`] that coalesces attempts by
//! idempotency key. `mainframe-server` owns the tasks that wait for insertion.

mod content;
mod errors;
mod ledger;
mod request;
mod slash;

use mainframe_types::acp::extensions::{
    MAINFRAME_META_NAMESPACE, PromptCapabilitiesMeta, PromptDelivery,
};
use mainframe_types::acp::session::PromptResponse;
use serde_json::{Value, json};

pub use errors::{prompt_cancelled, prompt_refused};
pub use ledger::{Claim, PromptLedger, Settlement, SubmissionId, TakeBack};
pub use request::{ParsedPrompt, parse_cancel, parse_cancel_request, parse_prompt};
pub use slash::SlashInvocation;

/// The answer to an inserted prompt: the wire id of its user message, the
/// same id its `user_message` update carries.
pub fn prompt_response(message_id: &str) -> Value {
    let response = PromptResponse {
        message_id: crate::encoder::user_message_id(message_id),
        meta: None,
    };
    serde_json::to_value(response).unwrap_or(Value::Null)
}

/// `capabilities.session.prompt`: baseline content only (text and resource
/// links), plus the Mainframe send context a prompt's `_meta` may carry.
pub fn prompt_capabilities() -> Value {
    let meta = PromptCapabilitiesMeta {
        delivery: vec![
            PromptDelivery::Hold,
            PromptDelivery::Steer,
            PromptDelivery::SteerOnly,
        ],
        attachment_ids: true,
        turn_context: true,
        file_reference: true,
    };
    json!({ "_meta": { MAINFRAME_META_NAMESPACE: meta } })
}

#[cfg(test)]
#[path = "request_tests.rs"]
mod request_tests;
