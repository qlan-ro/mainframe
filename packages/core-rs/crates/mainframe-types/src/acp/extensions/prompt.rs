use serde::{Deserialize, Serialize};

/// A refused `session/prompt`'s error `data["_mainframe.dev"]`: the refusal in
/// the user's words (also the JSON-RPC `message`) and, when there is one, an
/// action the client can offer to fix it before retrying.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptFailure {
    pub reason: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub remedy: Option<PromptRemedy>,
    /// The agent certainly did not get the prompt. Unset, it may have.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub never_delivered: bool,
}

/// An action that clears a prompt refusal.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PromptRemedy {
    /// The provider archived the chat's native session outside Mainframe:
    /// `POST /api/chats/{id}/native-session/unarchive`, then retry.
    UnarchiveNativeSession,
}

/// The send context a `session/prompt`'s `_meta["_mainframe.dev"]` carries:
/// uploaded attachment ids, how the prompt meets running foreground work and
/// the sender's private context for this turn. A plain ACP peer sends none
/// of it. A slash command is the prompt's text.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PromptSendMeta {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attachment_ids: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delivery: Option<PromptDelivery>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub turn_context: Option<crate::turn_context::TurnContext>,
    /// The agent can read to answer, and change nothing.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub read_only: bool,
}

/// How a prompt meets running foreground work. Absent means [`Self::Hold`].
/// An idle session inserts it right away under every value but `steer_only`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum PromptDelivery {
    /// Held in arrival order until foreground work ends.
    #[default]
    Hold,
    /// Folded into the running turn, or a turn of its own at once, past the
    /// queue and any background agents. Held only while the session takes no
    /// input, or when the agent cannot be steered.
    Steer,
    /// Folded into running work, or refused. Never held.
    SteerOnly,
}

/// `capabilities.session.prompt._meta["_mainframe.dev"]`: the parts of
/// [`PromptSendMeta`] this daemon honors.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptCapabilitiesMeta {
    pub delivery: Vec<PromptDelivery>,
    pub attachment_ids: bool,
    pub turn_context: bool,
    /// A `turnContext` may carry one `fileReference`.
    #[serde(default)]
    pub file_reference: bool,
}

/// Why a `session/prompt` was answered with `-32800` before insertion: the
/// error's `data["_mainframe.dev"]`. The client keeps the text as a draft.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptCancelled {
    pub withdrawn: PromptWithdrawal,
    /// Only for a connection that opted into `queuedPrompts`, and only when
    /// the withdrawal took the prompt back out of the queue.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub draft: Option<PromptDraft>,
}

/// A withdrawn prompt as the queue last held it, edits from any device
/// included: the draft to restore in place of the text that was sent.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptDraft {
    pub content: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attachment_ids: Option<Vec<String>>,
    /// The id the prompt's `_mainframe.dev/queue_state` ref carried.
    pub message_id: String,
    pub timestamp: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PromptWithdrawal {
    /// `session/cancel` covered it.
    SessionCancel,
    /// `$/cancel_request` named one of its attempts.
    RequestCancel,
    /// A queue control took it out of the queue, on any device.
    Removed,
    /// The session closed or ended first.
    Closed,
}

#[cfg(test)]
mod tests {
    use super::{PromptDelivery, PromptSendMeta};

    #[test]
    fn delivery_defaults_to_hold_and_rejects_unknown_values() {
        let parse = |value| serde_json::from_value::<PromptSendMeta>(value);
        assert_eq!(parse(serde_json::json!({})).unwrap().delivery, None);
        for (wire, delivery) in [
            ("hold", PromptDelivery::Hold),
            ("steer", PromptDelivery::Steer),
            ("steer_only", PromptDelivery::SteerOnly),
        ] {
            let meta = parse(serde_json::json!({ "delivery": wire })).unwrap();
            assert_eq!(meta.delivery, Some(delivery));
        }
        assert!(parse(serde_json::json!({ "delivery": "later" })).is_err());
        assert_eq!(PromptDelivery::default(), PromptDelivery::Hold);
    }
}
