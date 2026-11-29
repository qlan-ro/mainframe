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
    /// no queue entry to drain.
    pub(super) fn queued_message_metadata(
        &self,
        post: &Arc<Mutex<ActiveChat>>,
        session: &Arc<dyn AdapterSession>,
        attachment_previews: &[serde_json::Value],
        delivery: &Delivery<'_>,
    ) -> (HashMap<String, serde_json::Value>, String, bool) {
        let adapter_acks_replay = session.supports_replay_ack();
        let is_queued = (!holds_turn_queue(session.adapter_id())
            || matches!(delivery, Delivery::Steer { .. }))
            && adapter_acks_replay
            && post.lock_recover().chat.process_state == Some(Some(ProcessState::Working));
        let mut transient_metadata: HashMap<String, serde_json::Value> = HashMap::new();
        if !attachment_previews.is_empty() {
            transient_metadata.insert(
                "attachments".to_string(),
                serde_json::Value::Array(attachment_previews.to_vec()),
            );
        }
        if matches!(delivery, Delivery::Steer { .. }) {
            transient_metadata.insert("steered".to_string(), serde_json::json!(true));
        }
        let message_uuid = match delivery {
            Delivery::Steer {
                message_id: Some(id),
                ..
            } => (*id).to_owned(),
            _ => nanoid::nanoid!(),
        };
        if is_queued {
            transient_metadata.insert("queued".to_string(), serde_json::json!(true));
            transient_metadata.insert("uuid".to_string(), serde_json::json!(message_uuid));
        }
        (transient_metadata, message_uuid, is_queued)
    }

    pub(super) fn record_queued_ref(
        &self,
        chat_id: &str,
        message: &ChatMessage,
        uuid: String,
        content: &str,
        attachment_ids: Option<&[String]>,
    ) {
        let r = QueuedMessageRef {
            attempt: None,
            delivery: None,
            pause_reason: None,
            held_by_work: None,
            message_id: message.id.clone(),
            chat_id: chat_id.to_string(),
            uuid: uuid.clone(),
            content: content.to_string(),
            attachment_ids: attachment_ids.filter(|a| !a.is_empty()).map(|a| a.to_vec()),
            timestamp: message.timestamp.clone(),
            steered: message
                .metadata
                .as_ref()
                .is_some_and(|md| md.contains_key("steered"))
                .then_some(true),
        };
        self.shared.queued_refs.lock_recover().push(r);
        self.notify_queue_changed(chat_id);
        info!(
            chat_id,
            uuid,
            message_id = message.id,
            "queued message recorded"
        );
    }

    /// Rolls back `record_queued_ref`: a steer recorded the ref before
    /// calling the adapter so a fast-arriving replay ack would find it, but
    /// the call itself then failed — the CLI never got it, so it must not
    /// look queued either.
    pub(super) fn remove_queued_ref(&self, chat_id: &str, uuid: &str) {
        self.shared
            .queued_refs
            .lock_recover()
            .retain(|q| q.chat_id != chat_id || q.uuid != uuid);
        self.notify_queue_changed(chat_id);
    }
}
