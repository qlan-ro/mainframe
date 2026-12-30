//! The queued-turn bookkeeping half of `send_plain_text`: whether this send is
//! queued behind a running turn, the transient metadata that marks it as such,
//! and the `QueuedMessageRef` that makes it visible to
//! `_mainframe.dev/queue_state`. Split out of `send.rs` to keep that file under
//! the 300-line cap.

use super::*;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    /// Returns the transient metadata for this send, the uuid to force on the
    /// CLI's stdin `user` payload, and whether the send is queued (busy-turn
    /// bookkeeping only).
    ///
    /// The uuid is now minted unconditionally, not just for a queued send:
    /// history reconstruction's `id_or_nanoid` reads the transcript entry's own
    /// `uuid` for a human-typed prompt (`history_converters.rs`), so an
    /// unforced send commits to a daemon-minted nanoid the CLI can never
    /// reproduce on reload, and live and cold-reloaded ids must match — a gap
    /// closed at the source rather than excepted in the golden test. Forcing
    /// the uuid here reuses the exact mechanism the queued path already relies
    /// on for "replay parity" (`build_user_payload`'s `uuid` field), just
    /// without gating it on `is_queued`. Only the QUEUED bookkeeping (the
    /// `queued`/`uuid` transient-metadata flags `on_queued_processed` matches
    /// on, and `record_queued_ref`) stays conditional — an immediate send has
    /// no queue entry to drain. It is `provisional` instead, hidden from ACP
    /// clients until the adapter takes it (`reveal_send`).
    pub(super) fn queued_message_metadata(
        &self,
        post: &Arc<Mutex<ActiveChat>>,
        session: &Arc<dyn AdapterSession>,
        attachment_previews: &[serde_json::Value],
        delivery: &Delivery<'_>,
    ) -> (HashMap<String, serde_json::Value>, String, bool) {
        let adapter_acks_replay = session.supports_replay_ack();
        let is_queued = (!self.shared.holds_turn_queue(session.adapter_id())
            || delivery.is_steer())
            && adapter_acks_replay
            && post.lock_recover().chat.process_state == Some(Some(ProcessState::Working));
        let mut transient_metadata: HashMap<String, serde_json::Value> = HashMap::new();
        if !attachment_previews.is_empty() {
            transient_metadata.insert(
                "attachments".to_string(),
                serde_json::Value::Array(attachment_previews.to_vec()),
            );
        }
        if delivery.is_steer() {
            transient_metadata.insert("steered".to_string(), serde_json::json!(true));
        }
        let message_uuid = delivery
            .message_id()
            .map_or_else(|| nanoid::nanoid!(), str::to_owned);
        if is_queued {
            transient_metadata.insert("queued".to_string(), serde_json::json!(true));
            transient_metadata.insert("uuid".to_string(), serde_json::json!(message_uuid));
        } else {
            transient_metadata.insert("provisional".to_string(), serde_json::json!(true));
        }
        (transient_metadata, message_uuid, is_queued)
    }

    /// The adapter took an immediate send, so clients may show it now.
    pub(super) fn reveal_send(&self, chat_id: &str, message_id: &str) {
        let revealed = self
            .shared
            .messages
            .lock_recover()
            .reveal_prompt(chat_id, message_id);
        if revealed {
            self.shared.message_inserted(chat_id);
            self.event_handler.emit_display(chat_id);
        }
    }

    pub(super) fn record_queued_ref(
        &self,
        chat_id: &str,
        message: &ChatMessage,
        uuid: String,
        content: &str,
        attachment_ids: Option<&[String]>,
    ) {
        self.push_queued_ref(QueuedMessageRef {
            attempt: None,
            delivery: None,
            pause_reason: None,
            held_by_work: None,
            message_id: message.id.clone(),
            chat_id: chat_id.to_string(),
            uuid,
            content: content.to_string(),
            attachment_ids: attachment_ids.filter(|a| !a.is_empty()).map(|a| a.to_vec()),
            timestamp: message.timestamp.clone(),
            steered: message
                .metadata
                .as_ref()
                .is_some_and(|md| md.contains_key("steered"))
                .then_some(true),
        });
    }

    pub(super) fn push_queued_ref(&self, queued: QueuedMessageRef) {
        let QueuedMessageRef {
            chat_id,
            uuid,
            message_id,
            ..
        } = queued.clone();
        self.shared.queued_refs.lock_recover().push(queued);
        self.notify_queue_changed(&chat_id);
        info!(chat_id, uuid, message_id, "queued message recorded");
    }

    /// Rolls back `record_queued_ref`: a steer recorded the ref before
    /// calling the adapter so a fast-arriving replay ack would find it, but
    /// the call itself then failed — the CLI never got it, so it must not
    /// look queued either.
    pub(super) fn remove_queued_ref(&self, chat_id: &str, uuid: &str) {
        self.take_queued_ref(chat_id, uuid);
    }

    /// Takes `uuid`'s ref out of the queue clients see, returning it.
    pub(super) fn take_queued_ref(&self, chat_id: &str, uuid: &str) -> Option<QueuedMessageRef> {
        let mut taken = None;
        self.shared.queued_refs.lock_recover().retain(|q| {
            let hit = q.chat_id == chat_id && q.uuid == uuid;
            if hit {
                taken = Some(q.clone());
            }
            !hit
        });
        self.notify_queue_changed(chat_id);
        taken
    }
}
