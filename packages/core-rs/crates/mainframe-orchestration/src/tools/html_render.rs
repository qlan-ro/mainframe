//! `html_render`: publish a self-contained HTML document as a preview in the
//! chat's transcript (todo #437). The transcript row names the preview, and
//! the macOS desktop app runs the page on request in an isolated renderer;
//! other clients show only its title and size. The preview is stored
//! once, bound to the calling chat (the credential's identity) and to the
//! provider's id for the publishing tool call (from the request's `_meta`),
//! and the result is a small reference. The client resolves it through the
//! authenticated chat API, naming the call whose row shows it.

use mainframe_types::html_preview::{
    HtmlPreview, MAX_HTML_PREVIEW_BYTES, MAX_HTML_PREVIEW_BYTES_PER_CHAT,
    MAX_HTML_PREVIEW_TITLE_CHARS,
};
use mainframe_types::time::now_iso8601;
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};

use super::ToolDef;
use crate::calls::CallCtx;
use crate::errors::{ErrorCode, ToolError};
use crate::input::{Validate, check_opt_len, object_schema, parse_args};
use crate::ports::PreviewPublish;
use crate::service::OrchestrationService;

pub(super) fn definition() -> ToolDef {
    ToolDef {
        title: "Publish an HTML preview",
        description: "Publish a self-contained HTML document as a preview in this chat's \
            transcript, for example a chart, a table or a UI mock-up the user asked to see. \
            The transcript lists the preview by title and size, and the user can open the page \
            there in the Mainframe desktop app on macOS. Other clients show only the title and \
            size, so also describe the result in your reply. A page \
            gets no network access: inline every script, style, image (as a data: URL) and \
            font. It cannot call Mainframe or open links. Up to 256 KiB per document.",
        input_schema: object_schema(
            json!({
                "html": {
                    "type": "string",
                    "minLength": 1,
                    "description": "The complete HTML document, UTF-8, up to 262144 bytes."
                },
                "title": {
                    "type": "string",
                    "maxLength": MAX_HTML_PREVIEW_TITLE_CHARS,
                    "description": "A short name for the preview row."
                }
            }),
            &["html"],
        ),
        read_only: false,
        destructive: false,
        idempotent: true,
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    html: String,
    #[serde(default)]
    title: Option<String>,
}

impl Validate for Input {
    fn validate(&self) -> Result<(), ToolError> {
        if self.html.trim().is_empty() {
            return Err(ToolError::invalid("html must not be empty"));
        }
        if self.html.len() > MAX_HTML_PREVIEW_BYTES {
            return Err(ToolError::invalid(format!(
                "html is {} bytes; the limit is {MAX_HTML_PREVIEW_BYTES}",
                self.html.len()
            )));
        }
        check_opt_len("title", self.title.as_deref(), MAX_HTML_PREVIEW_TITLE_CHARS)
    }
}

/// The same call publishing the same document gets the same id, so a retried
/// call finds the first attempt's row. The chat and the call are part of the
/// digest: two chats, or two calls, never share a preview id.
fn preview_id(chat_id: &str, tool_call: &str, title: Option<&str>, html: &str) -> String {
    let mut digest = Sha256::new();
    for part in [chat_id, tool_call, title.map_or("\u{0}", |t| t), html] {
        digest.update(part.len().to_le_bytes());
        digest.update(part.as_bytes());
    }
    let hex: String = digest
        .finalize()
        .iter()
        .take(16)
        .map(|byte| format!("{byte:02x}"))
        .collect();
    format!("hp_{hex}")
}

pub(super) async fn run(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: Input = parse_args(args)?;
    let Some(tool_call) = ctx.tool_call.clone() else {
        return Err(ToolError::invalid(
            "The MCP client did not name the tool call in the request's _meta \
             (claudecode/toolUseId or callId), so the preview cannot be tied to it.",
        ));
    };
    let caller = svc.active_caller(ctx).await?;
    let title = input
        .title
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty());
    let preview = HtmlPreview {
        id: preview_id(&caller.id, &tool_call, title.as_deref(), &input.html),
        chat_id: caller.id,
        tool_call_id: tool_call,
        title,
        bytes: input.html.len(),
        html: input.html,
        created_at: now_iso8601(),
    };
    let stored = match svc
        .previews
        .publish(preview, MAX_HTML_PREVIEW_BYTES_PER_CHAT)
        .await?
    {
        PreviewPublish::Stored(preview) | PreviewPublish::Existing(preview) => preview,
        PreviewPublish::CallTaken => {
            return Err(ToolError::invalid(
                "This tool call already published a different preview.",
            ));
        }
        PreviewPublish::OverBudget { used } => {
            return Err(ToolError::new(
                ErrorCode::PreviewLimitExceeded,
                format!(
                    "This chat already holds {used} bytes of previews; the limit is \
                     {MAX_HTML_PREVIEW_BYTES_PER_CHAT}."
                ),
            ));
        }
    };
    serde_json::to_value(stored.reference()).map_err(ToolError::internal)
}

#[cfg(test)]
#[path = "html_render_tests.rs"]
mod tests;
