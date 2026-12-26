use super::maintenance_queue_edit::{MaintenanceEdit, QueueEdit};
use super::*;
use mainframe_types::sync::LockExt as _;

/// What became of a Remove on a queued message.
#[derive(Debug, Clone, PartialEq)]
pub enum QueuedCancel {
    /// Taken back, as the queue last held it, edits from any device included.
    /// One whose delivery reads `unconfirmed` may have gone out before.
    Cancelled(Box<QueuedMessageRef>),
    /// Its line already reached the provider, so it is part of the
    /// conversation.
    Sent,
    /// It is out of reach, and the daemon cannot tell whether it went out.
    Unknown,
    /// No queued message with that id.
    NotFound,
}

/// Who takes a queued message back.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Removal {
    /// A queue control: its watch reads `Removed`.
    Removed,
    /// Its sender: its watch carries what the queue last held.
    Withdrawn,
}

impl ChatManager {
    /// Rewrites a queued message as `content`, which runs `invocation`: what
    /// the new text names, looked up as a new prompt's text is. Nothing the
    /// old text named runs.
    pub async fn edit_queued_message(
        &self,
        chat_id: &str,
        message_id: &str,
        content: &str,
        invocation: Option<Invocation>,
    ) -> Result<(), SendError> {
        let rewrite = QueueEdit::Rewrite(content, invocation.as_ref());
        if self
            .edit_maintenance_input(chat_id, message_id, rewrite)
            .await?
            == MaintenanceEdit::Done
        {
            return Ok(());
        }
        let r = self.find_ref(chat_id, message_id);
        let Some(r) = r else {
            return Err(SendError::QueuedMessageGone);
        };
        let Some(session) = self.get_session_for_chat(chat_id) else {
            return Err(SendError::QueuedMessageGone);
        };

        // Before the original is taken back: its edit could not be sent.
        self.refuse_while_restarting()?;
        let cancelled = session.cancel_queued_message(r.uuid.clone()).await?;
        if !cancelled {
            info!(
                chat_id,
                uuid = r.uuid,
                "edit lost race: original already dequeued by CLI"
            );
            return Err(SendError::QueuedMessageGone);
        }

        self.shared
            .queued_refs
            .lock_recover()
            .retain(|q| q.uuid != r.uuid);
        self.notify_queue_changed(chat_id);
        self.shared
            .messages
            .lock_recover()
            .remove_by_id(chat_id, &r.message_id);
        self.event_handler.emit_display(chat_id);
        self.resend_edited(chat_id, &r, content, invocation).await
    }

    /// Resent under the same id, so whoever waits on the message gets the edit.
    async fn resend_edited(
        &self,
        chat_id: &str,
        queued: &QueuedMessageRef,
        content: &str,
        invocation: Option<Invocation>,
    ) -> Result<(), SendError> {
        let attachments = queued.attachment_ids.as_deref();
        let message = NewMessage::with_id(Some(queued.message_id.as_str()));
        let resent = self
            .send_turn(chat_id, content, attachments, invocation, false, message)
            .await;
        if resent.is_err() {
            self.shared
                .messages
                .lock_recover()
                .drop_prompt(chat_id, &queued.message_id);
        }
        resent.map(|_| ())
    }

    /// Takes a queued message back. `false` when it could not be: see
    /// [`cancel_queued_message_outcome`](Self::cancel_queued_message_outcome)
    /// for why.
    pub async fn cancel_queued_message(
        &self,
        chat_id: &str,
        message_id: &str,
    ) -> Result<bool, SendError> {
        let outcome = self.cancel_queued_message_outcome(chat_id, message_id);
        Ok(matches!(outcome.await?, QueuedCancel::Cancelled(_)))
    }

    /// Takes a queued message back, or says why it could not: its line
    /// already went out, it is gone and the daemon cannot tell whether it
    /// went out, or no queued message has that id.
    pub async fn cancel_queued_message_outcome(
        &self,
        chat_id: &str,
        message_id: &str,
    ) -> Result<QueuedCancel, SendError> {
        self.take_back_queued(chat_id, message_id, Removal::Removed)
            .await
    }

    /// [`Self::cancel_queued_message_outcome`] for `removal`.
    pub(super) async fn take_back_queued(
        &self,
        chat_id: &str,
        message_id: &str,
        removal: Removal,
    ) -> Result<QueuedCancel, SendError> {
        let edit = QueueEdit::Remove(removal);
        match self.edit_maintenance_input(chat_id, message_id, edit).await {
            Ok(MaintenanceEdit::Taken(queued)) => return Ok(QueuedCancel::Cancelled(queued)),
            Ok(MaintenanceEdit::Vanished) => return Ok(QueuedCancel::Unknown),
            Ok(MaintenanceEdit::NotQueued | MaintenanceEdit::Done) => {}
            Ok(MaintenanceEdit::Sent) => return Ok(QueuedCancel::Sent),
            Err(error) => return Err(error),
        }
        let r = self.find_ref(chat_id, message_id);
        let Some(r) = r else {
            return Ok(QueuedCancel::NotFound);
        };
        let Some(session) = self.get_session_for_chat(chat_id) else {
            return Ok(QueuedCancel::Unknown);
        };

        let cancelled = session.cancel_queued_message(r.uuid.clone()).await?;
        if !cancelled {
            info!(
                chat_id,
                uuid = r.uuid,
                "provider did not confirm cancellation"
            );
            return Ok(QueuedCancel::Unknown);
        }

        let queued = self.take_queued_ref(chat_id, &r.uuid);
        self.settle_taken_prompt(chat_id, &r.message_id, removal, queued.clone());
        self.event_handler.emit_display(chat_id);
        info!(chat_id, uuid = r.uuid, "queued message cancelled in CLI");
        Ok(QueuedCancel::Cancelled(Box::new(queued.unwrap_or(r))))
    }

    /// Ends the watch on a message taken out of the queue. A withdrawn one
    /// carries `queued`, taken out with it, so no edit lands in between.
    pub(super) fn settle_taken_prompt(
        &self,
        chat_id: &str,
        message_id: &str,
        removal: Removal,
        queued: Option<QueuedMessageRef>,
    ) {
        let mut messages = self.shared.messages.lock_recover();
        match (removal, queued) {
            (Removal::Withdrawn, Some(queued)) => messages.withdraw_prompt(chat_id, queued),
            _ => messages.take_prompt(chat_id, message_id),
        };
    }
}
