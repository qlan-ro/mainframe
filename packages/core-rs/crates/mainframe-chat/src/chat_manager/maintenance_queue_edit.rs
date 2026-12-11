use super::*;
use mainframe_db::idle_compaction_queue::DeliveryState;
use mainframe_types::sync::LockExt as _;

/// What an edit or Remove found in the maintenance queue.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum MaintenanceEdit {
    Done,
    /// No row with that id: the message, if any, is a CLI-held ref.
    NotQueued,
    /// The row left the store while it was being removed.
    Vanished,
    Sent,
}

impl ChatManager {
    /// Stores `input` with `content` in place of its text, keeping its delivery.
    fn rewrite_queued_input(
        &self,
        chat_id: &str,
        input: &mut mainframe_db::idle_compaction_queue::QueuedInput,
        content: &str,
    ) -> Result<(), SendError> {
        edit_input(input, content);
        self.shared.deps.idle_queue_put(chat_id, input)?;
        self.show_rewritten_input(chat_id, input);
        Ok(())
    }

    /// Shows the stored rewrite of `input` in the transcript and queue.
    pub(super) fn show_rewritten_input(
        &self,
        chat_id: &str,
        input: &mainframe_db::idle_compaction_queue::QueuedInput,
    ) {
        self.shared
            .messages
            .lock_recover()
            .update_in_place(chat_id, |message| {
                if message.id != input.message.id {
                    return false;
                }
                *message = input.message.clone();
                true
            });
        for r in self
            .shared
            .queued_refs
            .lock_recover()
            .iter_mut()
            .filter(|r| r.uuid == input.uuid)
        {
            r.content.clone_from(&input.content);
            r.delivery = input.delivery.recovery_label();
            if r.delivery.is_none() {
                r.attempt = None;
            }
        }
    }

    pub(super) async fn edit_maintenance_input(
        &self,
        chat_id: &str,
        message_id: &str,
        content: Option<&str>,
    ) -> Result<MaintenanceEdit, SendError> {
        let _lock = self
            .handoff_locks
            .acquire(&format!("maintenance:{chat_id}"))
            .await;
        let Some(mut input) = self
            .shared
            .deps
            .idle_queue_list(chat_id)?
            .into_iter()
            .find(|input| input.message.id == message_id)
        else {
            return Ok(MaintenanceEdit::NotQueued);
        };
        let retry = input.delivery == DeliveryState::Rejected;
        if let Some(content) = content {
            if input.delivery == DeliveryState::Unconfirmed {
                return Err(AdapterError::Unavailable(
                    "Delivery is uncertain. Resolve this queued prompt before editing it.",
                )
                .into());
            }
            input.set_delivery(DeliveryState::Pending);
            self.rewrite_queued_input(chat_id, &mut input, content)?;
        } else {
            let outcome = self.dismiss_maintenance_input(chat_id, &input)?;
            if outcome != MaintenanceEdit::Done {
                return Ok(outcome);
            }
        }
        self.notify_queue_changed(chat_id);
        self.event_handler.emit_display(chat_id);
        if content.is_none()
            || retry
            || !self
                .get_chat(chat_id)
                .is_some_and(|chat| holds_turn_queue(&chat.adapter_id))
        {
            self.shared.schedule_maintenance_drain(chat_id);
        }
        Ok(MaintenanceEdit::Done)
    }
    pub async fn confirm_uncertain_input(
        &self,
        chat_id: &str,
        message_id: &str,
    ) -> Result<(), SendError> {
        let _lock = self
            .handoff_locks
            .acquire(&format!("maintenance:{chat_id}"))
            .await;
        let Some(input) = self
            .shared
            .deps
            .idle_queue_list(chat_id)?
            .into_iter()
            .find(|input| {
                input.message.id == message_id && input.delivery == DeliveryState::Unconfirmed
            })
        else {
            return Ok(());
        };
        self.disarm_queue_write(chat_id, &input.uuid);
        if self.shared.deps.idle_queue_remove(chat_id, &input.uuid)? {
            self.remove_queued_ref(chat_id, &input.uuid);
            self.confirm_queued_message(chat_id, message_id, true);
            self.notify_queue_changed(chat_id);
            self.event_handler.emit_display(chat_id);
            self.shared.schedule_maintenance_drain(chat_id);
        }
        Ok(())
    }

    /// Removes `input`, disarmed under the chat's write gate first, so a
    /// final check cannot admit it meanwhile.
    pub(super) fn dismiss_maintenance_input(
        &self,
        chat_id: &str,
        input: &mainframe_db::idle_compaction_queue::QueuedInput,
    ) -> Result<MaintenanceEdit, SendError> {
        let outcome = self.release_queued_write(chat_id, input);
        if outcome != MaintenanceEdit::Done {
            return Ok(outcome);
        }
        if !self.shared.deps.idle_queue_discard(chat_id, &input.uuid)? {
            return Ok(MaintenanceEdit::Vanished);
        }
        self.forget_queued_input(chat_id, input);
        Ok(MaintenanceEdit::Done)
    }

    /// Disarms `input`'s write unless it already went out.
    pub(super) fn release_queued_write(
        &self,
        chat_id: &str,
        input: &mainframe_db::idle_compaction_queue::QueuedInput,
    ) -> MaintenanceEdit {
        self.shared.with_queue_write_gate(chat_id, |gate| {
            if gate.write_completed(input) {
                return MaintenanceEdit::Sent;
            }
            if gate.was_written(input) {
                return MaintenanceEdit::Vanished;
            }
            gate.disarm(&input.uuid);
            MaintenanceEdit::Done
        })
    }

    /// Drops the removed `input` from the transcript and queue.
    pub(super) fn forget_queued_input(
        &self,
        chat_id: &str,
        input: &mainframe_db::idle_compaction_queue::QueuedInput,
    ) {
        self.shared
            .messages
            .lock_recover()
            .remove_by_id(chat_id, &input.message.id);
        self.remove_queued_ref(chat_id, &input.uuid);
    }
}

pub(super) fn edit_input(
    input: &mut mainframe_db::idle_compaction_queue::QueuedInput,
    content: &str,
) {
    if !input.content.is_empty()
        && input.message.content.last().is_some_and(|c| {
            matches!(c,
        MessageContent::Leaf(LeafContent::Text { text, .. }) if text == &input.content)
        })
    {
        input.message.content.pop();
    }
    if !content.is_empty() {
        input
            .message
            .content
            .push(MessageContent::Leaf(LeafContent::Text {
                text: content.to_owned(),
                parent_tool_use_id: None,
            }));
    }
    input.prepared_text = match (input.text_prefix.is_empty(), content.is_empty()) {
        (true, _) => content.to_owned(),
        (false, true) => input.text_prefix.clone(),
        (false, false) => format!("{}\n\n{content}", input.text_prefix),
    };
    input.content = content.to_owned();
}
