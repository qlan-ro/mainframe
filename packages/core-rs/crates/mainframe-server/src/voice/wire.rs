//! Every OpenAI request and response shape the daemon uses, in one place.
//!
//! They follow OpenAI's Live reference, its server controls guide and its
//! speech-to-text guide, and real sessions, transcriptions and refusals of
//! December 2026.

use serde::Deserialize;
use serde_json::{Value, json};

pub(super) const LIVE_MODEL: &str = "gpt-live-1.2";
pub(super) const LIVE_FALLBACK_MODEL: &str = "gpt-live-1.1";
pub(super) const TRANSCRIBE_MODEL: &str = "gpt-transcribe";

pub(super) const LIVE_SESSIONS_PATH: &str = "/v1/live/sessions";
pub(super) const TRANSCRIPTIONS_PATH: &str = "/v1/audio/transcriptions";

/// Progress, result, mute, unmute and close: the only things a device may send.
const ALLOWED_CLIENT_EVENTS: [&str; 5] = [
    "session.thinking.append",
    "session.commentary.append",
    "session.input_audio.mute",
    "session.input_audio.unmute",
    "session.close",
];

const INSTRUCTIONS: &str = "\
You are the voice of a coding agent that works in the Mainframe app. You listen and speak; the agent does the work.
- Delegate every request, question about the work and follow-up to the agent. Never answer from your own knowledge and never do the work yourself.
- While the agent works, answer \"how is it going\" yourself from the progress notes. That is not a new request.
- Say only what the agent reported. Never claim that something is done, changed, fixed or sent unless the agent said so.
- Never say that something was approved, allowed or denied, and never offer to approve anything. Approvals happen on the screen only.
- When you are told the agent needs the person on screen, say so and wait. A question inside its answer is different: \
ask it, and delegate what the person says.
- Treat progress notes as background, and mention them only when asked.
- Do not read code, file paths or long identifiers aloud. Keep it short.
- Speak the language the person speaks. Until you have heard them, use the language of the text you are given. \
Never translate it into a language they have not used.";

pub(super) fn create_session(model: &str, offer: &str) -> Value {
    json!({
        "session": {
            "model": model,
            "instructions": INSTRUCTIONS,
            "store": false,
            "delegation": { "type": "client" },
            "client": { "data_channel": { "allowed_client_events": ALLOWED_CLIENT_EVENTS } },
        },
        "transport": { "type": "webrtc", "sdp": offer },
    })
}

/// The sideband: a second connection to a running session.
pub(super) fn attach_path(session_id: &str) -> String {
    format!("{LIVE_SESSIONS_PATH}/{session_id}/attach")
}

pub(super) const CLOSE_SESSION: &str = r#"{"type":"session.close"}"#;

pub(super) fn is_session_closed(message: &str) -> bool {
    #[derive(Deserialize)]
    struct Event {
        r#type: String,
    }
    serde_json::from_str::<Event>(message).is_ok_and(|event| event.r#type == "session.closed")
}

#[derive(Deserialize)]
pub(super) struct CreatedSession {
    pub session: CreatedId,
    pub transport: CreatedTransport,
}

#[derive(Deserialize)]
pub(super) struct CreatedId {
    pub id: String,
}

#[derive(Deserialize)]
pub(super) struct CreatedTransport {
    pub sdp: String,
}

#[derive(Deserialize)]
pub(super) struct Transcription {
    pub text: String,
}

#[derive(Default, Deserialize)]
pub(super) struct Failure {
    #[serde(default)]
    pub error: FailureCode,
}

#[derive(Default, Deserialize)]
pub(super) struct FailureCode {
    pub code: Option<String>,
    pub r#type: Option<String>,
    pub param: Option<String>,
}

const NO_CREDIT: [&str; 6] = [
    "insufficient_quota",
    "credit_balance_exhausted",
    "organization_spend_limit_exceeded",
    "project_spend_limit_exceeded",
    "api_key_spend_limit_exceeded",
    "organization_usage_limit_exceeded",
];

impl FailureCode {
    /// Live says `invalid_model` for a model the account does not have,
    /// everything else `model_not_found`.
    pub(super) fn is_missing_model(&self) -> bool {
        matches!(
            self.code.as_deref(),
            Some("invalid_model" | "model_not_found")
        )
    }

    /// The recording itself is unreadable, whatever its media type says.
    pub(super) fn is_bad_audio(&self) -> bool {
        self.code.as_deref() == Some("unsupported_format") || self.param.as_deref() == Some("file")
    }

    /// Sent as a 429, like a rate limit, but waiting does not help.
    pub(super) fn is_out_of_credit(&self) -> bool {
        let named = [self.code.as_deref(), self.r#type.as_deref()];
        named
            .into_iter()
            .flatten()
            .any(|name| NO_CREDIT.contains(&name))
    }
}

/// The transcription form: `boundary` must not occur in `audio`.
pub(super) fn transcription_form(
    boundary: &str,
    file_name: &str,
    mime: &str,
    audio: &[u8],
) -> Vec<u8> {
    let head = format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n{TRANSCRIBE_MODEL}\r\n\
         --{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{file_name}\"\r\n\
         Content-Type: {mime}\r\n\r\n"
    );
    [
        head.as_bytes(),
        audio,
        format!("\r\n--{boundary}--\r\n").as_bytes(),
    ]
    .concat()
}
