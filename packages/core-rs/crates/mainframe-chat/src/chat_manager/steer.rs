//! Steering: a message folded into a chat's running turn (the orchestration
//! MCP server's `chat_send` in `steer` mode). It is stored and displayed like
//! any other user message; only the adapter call differs.
use super::*;
use mainframe_types::sync::LockExt as _;
use std::time::Duration;

impl ChatManager {
    /// Delivers `content` into `chat_id`'s active turn at the adapter's next
    /// safe boundary. Fails when the chat has no live, working session or its
    /// adapter cannot steer; the caller then queues instead.
    pub async fn steer_message(&self, chat_id: &str, content: &str) -> Result<(), SendError> {
        self.steer_with_attachments(chat_id, content, None).await
    }

    pub async fn steer_with_attachments(
        &self,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
    ) -> Result<(), SendError> {
        self.steer_with_message_id(chat_id, content, attachment_ids, None)
            .await
    }

    pub async fn steer_with_message_id(
        &self,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
        message_id: Option<&str>,
    ) -> Result<(), SendError> {
        let message_id = message_id.filter(|id| valid_steer_id(id));
        let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
        let (_send, _input) = tokio::time::timeout_at(deadline, async {
            let send = self.lifecycle.begin_send(chat_id).await;
            self.lifecycle.wait_for_interrupt(chat_id).await;
            let input = self
                .handoff_locks
                .acquire(&format!("maintenance:{chat_id}"))
                .await;
            (send, input)
        })
        .await
        .map_err(|_| SendError::SteerBusy)?;
        let _reservation = match message_id {
            Some(id) => Some(self.shared.reserve_steer_id(chat_id, id, deadline).await?),
            None => None,
        };
        if self.shared.maintenance.active(chat_id)
            || (!self.held_queue_turn_running(chat_id) && self.input_reserved(chat_id)?)
        {
            return Err(SendError::NoActiveTurn(chat_id.to_string()));
        }
        let (post, session) = self.require_live_session(chat_id)?;
        if !session.ready_for_input() {
            return Err(SendError::NoActiveTurn(chat_id.to_string()));
        }
        if !session.supports_steer() {
            return Err(SendError::SteerUnsupported(chat_id.to_string()));
        }
        let working = post.lock_recover().chat.process_state == Some(Some(ProcessState::Working));
        if !working {
            return Err(SendError::NoActiveTurn(chat_id.to_string()));
        }
        let steer = Delivery::Steer {
            message_id,
            deadline,
        };
        self.send_plain_text(&post, &session, chat_id, content, attachment_ids, steer)
            .await?;
        info!(chat_id, "steer message sent");
        Ok(())
    }
}

pub(super) struct SteerIdReservation<'a> {
    ids: &'a DashMap<String, ()>,
    id: &'a str,
}

impl Drop for SteerIdReservation<'_> {
    fn drop(&mut self) {
        self.ids.remove(self.id);
    }
}

impl ChatShared {
    async fn reserve_steer_id<'a>(
        &'a self,
        chat_id: &str,
        id: &'a str,
        deadline: tokio::time::Instant,
    ) -> Result<SteerIdReservation<'a>, SendError> {
        use dashmap::mapref::entry::Entry;

        let Entry::Vacant(entry) = self.steer_ids.entry(id.to_owned()) else {
            return Err(SendError::SteerIdInUse);
        };
        entry.insert(());
        let reservation = SteerIdReservation {
            ids: &self.steer_ids,
            id,
        };
        if self
            .queued_refs
            .lock_recover()
            .iter()
            .any(|row| row.uuid == id)
            || self
                .messages
                .lock_recover()
                .get(chat_id)
                .is_some_and(|messages| messages.iter().any(|message| message.id == id))
        {
            return Err(SendError::SteerIdInUse);
        }
        let deps = self.deps.clone();
        let uuid = id.to_owned();
        let lookup = tokio::task::spawn_blocking(move || deps.idle_queue_contains_uuid(&uuid));
        let exists = tokio::time::timeout_at(deadline, lookup)
            .await
            .map_err(|_| SendError::SteerBusy)?
            .map_err(|_| SendError::SteerBusy)?
            .map_err(|error| {
                tracing::warn!(chat_id, %error, "could not check steer UUID");
                SendError::SteerBusy
            })?;
        if exists {
            return Err(SendError::SteerIdInUse);
        }
        Ok(reservation)
    }
}

fn valid_steer_id(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(i, byte)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        })
}
