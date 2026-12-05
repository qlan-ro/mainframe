//! The dispatch half of `send_message`: command vs plain text, and the
//! first-message titling both share. The queued-turn bookkeeping
//! (`queued_message_metadata`, `record_queued_ref`) lives in the sibling
//! `send_queue.rs`.

use super::*;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    /// First-message titling: the deterministic fallback, then LLM summarization.
    /// No-op once the chat has a title — EXCEPT a fork's provisional title, which
    /// still triggers generation on the first send even though it is non-empty:
    /// without this, a fork's `<title> (fork)` title would never be replaced. A
    /// user rename before that first message (the title no longer equals the
    /// stored provisional title) still wins, and so does disabled generation
    /// (`do_generate_title`'s own no-op).
    pub(super) fn assign_initial_title(
        &self,
        cell: &Arc<Mutex<ActiveChat>>,
        chat_id: &str,
        content: &str,
    ) {
        let current_title = cell.lock_recover().chat.title.clone().unwrap_or_default();
        let title_empty = current_title.is_empty();
        let is_untouched_fork_title =
            storage_event!(self.shared, Some(chat_id); self.shared.deps.get_pending_fork(chat_id))
                .is_some_and(|pending| pending.provisional_title == current_title);
        if !title_empty && !is_untouched_fork_title {
            return;
        }

        // Both title paths must see the reader's text, not the markers the
        // composer wraps around it (message_markers.rs).
        let visible_content = visible_message_text(content);

        if title_empty {
            let title = derive_title_from_message(&visible_content);
            {
                let mut guard = cell.lock_recover();
                guard.chat.title = Some(title.clone());
            }
            let chat = cell.lock_recover().chat.clone();
            storage_event!(
                self.shared, Some(chat_id);
                self.shared.update_and_emit(
                    chat,
                    &ChatPatch {
                        title: Some(title),
                        ..Default::default()
                    },
                )
            );
        }
        // Title generation runs WITHOUT awaiting: it shells out to the CLI, so
        // awaiting it here would both stall the send and shift its `chat.updated`
        // ahead of the turn's result/contextUsage events. Spawn it so the emission
        // lands after the turn. A fork's provisional title is left exactly as
        // `create_fork` stored it until generation produces one.
        let lifecycle = self.lifecycle.clone();
        let chat_id_owned = chat_id.to_string();
        tokio::spawn(async move {
            lifecycle
                .do_generate_title(&chat_id_owned, &visible_content)
                .await;
        });
    }

    /// Both dispatch shapes store and emit the user's text, so they share this.
    ///
    /// `vendor_id`, when given, becomes the stored message's own id in place of
    /// a minted nanoid — the same uuid handed to `send_message` below, so the
    /// CLI records this turn's transcript entry under the id the daemon already
    /// committed to live (live and cold-reloaded ids must match).
    pub(super) fn store_user_message(
        &self,
        chat_id: &str,
        message_content: Vec<MessageContent>,
        transient_metadata: HashMap<String, serde_json::Value>,
        attachment_ids: Option<&[String]>,
        vendor_id: Option<String>,
    ) -> ChatMessage {
        let message = self
            .shared
            .messages
            .lock_recover()
            .create_transient_message_with_vendor_id(
                chat_id,
                ChatMessageType::User,
                message_content,
                if transient_metadata.is_empty() {
                    None
                } else {
                    Some(transient_metadata)
                },
                vendor_id,
            );
        self.shared
            .messages
            .lock_recover()
            .append(chat_id, message.clone());
        self.event_handler.emit_display(chat_id);
        if attachment_ids.map(|a| !a.is_empty()).unwrap_or(false) {
            self.emit(DaemonEvent::ContextUpdated {
                chat_id: chat_id.to_string(),
                file_paths: None,
            });
        }
        message
    }

    pub(super) async fn send_plain_text(
        &self,
        post: &Arc<Mutex<ActiveChat>>,
        session: &Arc<dyn AdapterSession>,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
        delivery: Delivery<'_>,
    ) -> Result<Option<String>, SendError> {
        let outgoing = self
            .prepare_outgoing(chat_id, content, attachment_ids)
            .await;
        let (transient_metadata, message_uuid, is_queued) =
            self.queued_message_metadata(post, session, &outgoing.attachment_previews, &delivery);
        let message = self.store_user_message(
            chat_id,
            outgoing.message_content,
            transient_metadata,
            attachment_ids,
            Some(message_uuid.clone()),
        );
        let mut pending = PendingMessage {
            chat_id,
            content,
            attachment_ids,
            message,
            message_uuid,
            is_queued,
            text: outgoing.text,
            images: outgoing.images,
        };
        match delivery {
            Delivery::Steer | Delivery::InputSteer(_) => {
                self.deliver_steer(post, session, pending).await?;
                Ok(None)
            }
            Delivery::Turn { handoff } => {
                pending.text = with_handoff(handoff, pending.text);
                self.deliver_turn(post, session, pending).await
            }
        }
    }
}

fn with_handoff(handoff: Option<&str>, text: String) -> String {
    match handoff {
        Some(block) => crate::handoff::render::prepend_block(block, &text),
        None => text,
    }
}

mod delivery;
use delivery::PendingMessage;

mod command;
