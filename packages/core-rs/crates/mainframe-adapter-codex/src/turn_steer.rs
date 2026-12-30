//! `turn/steer`: folds a message into Codex's running turn. The shape
//! (`threadId`, `expectedTurnId`, `input`) follows t3code's Codex adapter and
//! is pending live verification (spec Gate 0). `expectedTurnId` makes the
//! app-server reject a steer that raced the turn's end instead of starting a
//! new turn with it.

use mainframe_adapter_api::{ImageInput, SessionSink};
use mainframe_types::sync::LockExt as _;
use serde_json::{Value, json};

use super::{AdapterError, CodexSession};
use crate::jsonrpc::RpcFailure;
use crate::session_state::CodexSessionState;

/// The `turn/steer` params for a message and its images.
pub(crate) fn steer_params(
    thread_id: &str,
    turn_id: &str,
    message: &str,
    images: &[ImageInput],
) -> Result<Value, AdapterError> {
    let crate::user_input::TurnInput {
        input,
        undeliverable,
    } = crate::user_input::build_turn_input(message, images);
    if !undeliverable.is_empty() {
        return Err(AdapterError::DeliveryRejected(
            "Codex could not steer with these images".to_string(),
        ));
    }
    let input = serde_json::to_value(&input).map_err(AdapterError::from)?;
    Ok(json!({ "threadId": thread_id, "expectedTurnId": turn_id, "input": input }))
}

/// A refusal and a request that was never written leave the turn untouched; a
/// request that went unanswered may have joined it.
fn steer_error(failure: RpcFailure) -> AdapterError {
    match failure {
        RpcFailure::Rejected(error) | RpcFailure::NotWritten(error) => {
            AdapterError::DeliveryRejected(error.0)
        }
        RpcFailure::Unconfirmed(error) => error.into(),
    }
}

impl CodexSessionState {
    /// Codex streams a steer as a user item once the model has it.
    pub(crate) fn steer_read(&mut self, uuid: &str, sink: &dyn SessionSink) {
        if let Some(at) = self.unread_steers.iter().position(|held| held == uuid) {
            self.unread_steers.remove(at);
            sink.on_queued_processed(uuid);
        }
    }

    /// Nothing reads a steer once its turn has ended, so none may go on waiting.
    pub(crate) fn settle_steers(&mut self, sink: &dyn SessionSink) {
        for uuid in std::mem::take(&mut self.unread_steers) {
            sink.on_queued_processed(&uuid);
        }
    }
}

impl CodexSession {
    /// [`Self::steer_inner`] in the session's span, as the adapter trait returns it.
    pub(super) fn steer_future(
        &self,
        message: String,
        images: Vec<ImageInput>,
        uuid: Option<String>,
    ) -> mainframe_adapter_api::BoxFuture<'_, Result<(), AdapterError>> {
        use tracing::Instrument as _;
        Box::pin(
            self.steer_inner(message, images, uuid)
                .instrument(self.span.clone()),
        )
    }

    pub(super) async fn steer_inner(
        &self,
        message: String,
        images: Vec<ImageInput>,
        uuid: Option<String>,
    ) -> Result<(), AdapterError> {
        let client = self.client.lock_recover().clone();
        // Noted before it is written, and only while its turn runs: its echo or the
        // turn's end can come before the answer.
        let (client, params) = {
            let mut st = self.state.lock_recover();
            let (Some(client), Some(thread_id), Some(turn_id)) = (
                client,
                st.thread_id.as_deref(),
                st.current_turn_id.as_deref(),
            ) else {
                return Err(AdapterError::NoActiveTurn(self.id.clone()));
            };
            let mut params = steer_params(thread_id, turn_id, &message, &images)?;
            if let Some(uuid) = &uuid {
                // Echoed as the steered prompt's `clientId`, which history keeps as its id.
                params["clientUserMessageId"] = Value::String(uuid.clone());
                st.unread_steers.push(uuid.clone());
            }
            (client, params)
        };
        let sent = client.request_with_disposition("turn/steer", Some(params));
        if let Err(failure) = sent.await {
            let mut st = self.state.lock_recover();
            st.unread_steers.retain(|held| Some(held) != uuid.as_ref());
            return Err(steer_error(failure));
        }
        self.touch_activity();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::jsonrpc::JsonRpcError;

    #[test]
    fn only_an_unanswered_steer_may_have_been_delivered() {
        let error = || JsonRpcError("turn ended".to_string());
        assert!(matches!(
            steer_error(RpcFailure::Rejected(error())),
            AdapterError::DeliveryRejected(_)
        ));
        assert!(matches!(
            steer_error(RpcFailure::NotWritten(error())),
            AdapterError::DeliveryRejected(_)
        ));
        assert!(!matches!(
            steer_error(RpcFailure::Unconfirmed(error())),
            AdapterError::DeliveryRejected(_)
        ));
    }

    #[test]
    fn steer_params_include_local_images_and_refuse_unsupported_formats() {
        let mut image = ImageInput {
            media_type: "image/png".into(),
            data: "AAA".into(),
            path: Some("/tmp/shot.png".into()),
        };
        let params =
            steer_params("th1", "tu1", "look at this", std::slice::from_ref(&image)).unwrap();
        assert_eq!(
            params["input"][0],
            json!({"type": "localImage", "path": "/tmp/shot.png"})
        );
        assert_eq!(params["input"][1]["text"], "look at this");

        image.media_type = "image/heic".into();
        assert!(matches!(
            steer_params("th1", "tu1", "look at this", &[image]),
            Err(AdapterError::DeliveryRejected(_))
        ));
    }

    #[test]
    fn steer_params_name_the_turn_they_expect() {
        let params = steer_params("th1", "tu1", "also check the tests", &[]).unwrap();
        assert_eq!(params["threadId"], "th1");
        assert_eq!(params["expectedTurnId"], "tu1");
        assert_eq!(params["input"][0]["type"], "text");
        assert_eq!(params["input"][0]["text"], "also check the tests");
    }
}
