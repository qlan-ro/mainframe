//! Editor sessions over one server. A server outlives its sessions and
//! accepts `initialize` only once, so the first session's handshake result is
//! cached and every later session's `initialize` is answered from it.

use mainframe_runtime::process::StdinPermit;
use serde_json::Value;

use super::handle::{Inner, LspServerHandle, Shared};
use super::slot::{ClientSlot, DeferredInitialize};
use crate::framing;
use crate::protocol::{self, EditorMessage};

/// The server's `initialize` handshake.
#[derive(Default)]
pub(crate) enum Handshake {
    /// No session has sent `initialize` yet, or the server refused it.
    #[default]
    Fresh,
    /// Session `session`'s request `id` is with the server.
    Pending { id: Value, session: u64 },
    /// The server's `initialize` result.
    Done(Value),
}

fn handle_replay(
    slot: &mut ClientSlot,
    handshake: &Handshake,
    kind: &EditorMessage,
    message: &str,
) -> bool {
    if slot.is_replaying() {
        match (kind, handshake) {
            (EditorMessage::Initialize { id }, Handshake::Done(result)) => {
                slot.send_now(protocol::result_reply(id, result));
                return true;
            }
            (EditorMessage::Initialize { id }, Handshake::Pending { .. }) => {
                slot.deferred_initialize = Some(DeferredInitialize {
                    id: id.clone(),
                    message: message.to_owned(),
                });
                return true;
            }
            // Answering a server request is not yet past the handshake.
            (EditorMessage::Response { .. }, _) => {}
            _ => slot.go_live(),
        }
    }
    false
}

impl Inner {
    /// Makes `slot` the session, replaying the handshake when a session
    /// already started it, and returns the session it replaces.
    pub(super) fn install_client(&mut self, mut slot: ClientSlot) -> Option<ClientSlot> {
        if !matches!(self.handshake, Handshake::Fresh) {
            slot.start_replay();
        }
        self.client.replace(slot)
    }
}

impl Shared {
    /// Records the response to the pending `initialize`, answers a session
    /// that parked its own meanwhile, and returns whether the response goes
    /// on to the attached session: only when that session sent the request.
    pub(super) fn settle_handshake(
        &self,
        inner: &mut Inner,
        sender: u64,
        response: &Value,
    ) -> bool {
        let Inner {
            client, handshake, ..
        } = inner;
        let to_sender = client.as_ref().is_some_and(|slot| slot.id == sender);
        let deferred = client
            .as_mut()
            .and_then(|slot| slot.deferred_initialize.take());
        match protocol::response_result(response) {
            Some(result) => {
                tracing::info!("cached LSP initialize result");
                if let (Some(slot), Some(deferred)) = (client.as_ref(), deferred) {
                    slot.send_now(protocol::result_reply(&deferred.id, result));
                }
                *handshake = Handshake::Done(result.clone());
            }
            None => {
                *handshake = Handshake::Fresh;
                if let (Some(slot), Some(deferred)) = (client.as_mut(), deferred) {
                    // The refusal leaves the server uninitialized: the parked
                    // request becomes the handshake.
                    slot.go_live();
                    match self.try_write(&deferred.message) {
                        Ok(()) => {
                            *handshake = Handshake::Pending {
                                id: deferred.id,
                                session: slot.id,
                            };
                        }
                        Err(error) => {
                            tracing::warn!(
                                %error,
                                "parked LSP initialize not written to the server"
                            );
                            slot.send_now(protocol::error_reply(
                                &deferred.id,
                                "The language server is not reading its input",
                            ));
                        }
                    }
                }
            }
        }
        to_sender
    }
}

impl LspServerHandle {
    /// Decides what happens to one message from session `session` and
    /// writes it with `permit` when it goes to the server. Deciding and
    /// writing under one lock orders it against a replacing session's
    /// cleanup. A replaced session's messages are dropped, a reattaching
    /// session's `initialize` is answered from the cache, and `initialized`
    /// reaches the server once.
    pub(crate) fn admit(
        &self,
        session: u64,
        kind: &EditorMessage,
        message: &str,
        permit: StdinPermit<'_>,
    ) {
        let mut inner = self.lock();
        let Inner {
            client,
            handshake,
            initialized_sent,
            ..
        } = &mut *inner;
        let Some(slot) = client.as_mut().filter(|slot| slot.id == session) else {
            return;
        };
        if handle_replay(slot, handshake, kind, message) {
            return;
        }
        match kind {
            EditorMessage::Initialize { id } if matches!(handshake, Handshake::Fresh) => {
                *handshake = Handshake::Pending {
                    id: id.clone(),
                    session,
                };
            }
            EditorMessage::Initialized
                if matches!(handshake, Handshake::Done(_))
                    && std::mem::replace(initialized_sent, true) =>
            {
                return;
            }
            EditorMessage::DidOpen { uri } => {
                slot.open_documents.insert(uri.clone());
            }
            EditorMessage::DidClose { uri } => {
                slot.open_documents.remove(uri);
            }
            EditorMessage::Response { id } => {
                slot.unanswered.remove(&id.to_string());
            }
            _ => {}
        }
        permit.write(framing::encode(message));
    }

    #[cfg(test)]
    pub(crate) fn initialize_result(&self) -> Option<Value> {
        match &self.lock().handshake {
            Handshake::Done(result) => Some(result.clone()),
            _ => None,
        }
    }
}

#[cfg(test)]
#[path = "session_tests.rs"]
mod tests;
