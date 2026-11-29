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
}

impl ChatManager {
    fn update_queued_ref_text(&self, uuid: &str, content: &str) {
        for r in self
            .shared
            .queued_refs
            .lock_recover()
            .iter_mut()
            .filter(|r| r.uuid == uuid)
        {
            r.content = content.to_owned();
            r.delivery = None;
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
            edit_input(&mut input, content)?;
            self.shared.deps.idle_queue_put(chat_id, &input)?;
            self.shared
                .messages
                .lock_recover()
                .update_in_place(chat_id, |message| {
                    if message.id != message_id {
                        return false;
                    }
                    *message = input.message.clone();
                    true
                });
            self.update_queued_ref_text(&input.uuid, content);
        } else if !self.dismiss_maintenance_input(chat_id, &input)? {
            return Ok(MaintenanceEdit::Vanished);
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
    /// final check cannot admit it meanwhile. A row whose line already went out is not removed:
    /// `QueuedMessageGone`.
    fn dismiss_maintenance_input(
        &self,
        chat_id: &str,
        input: &mainframe_db::idle_compaction_queue::QueuedInput,
    ) -> Result<bool, SendError> {
        let (message_id, uuid) = (input.message.id.as_str(), input.uuid.as_str());
        // Disarmed under the gate, so no final check admits it once this
        // returns; the store is updated after the gate is released.
        let written = self.shared.with_queue_write_gate(chat_id, |gate| {
            let written = gate.was_written(input);
            if !written {
                gate.disarm(uuid);
            }
            written
        });
        if written {
            info!(
                chat_id,
                uuid, "cancel lost race: queued message already written"
            );
            return Err(SendError::QueuedMessageGone);
        }
        if !self.shared.deps.idle_queue_remove(chat_id, uuid)? {
            return Ok(false);
        }
        self.shared
            .messages
            .lock_recover()
            .remove_by_id(chat_id, message_id);
        self.remove_queued_ref(chat_id, uuid);
        Ok(true)
    }
}

fn edit_input(
    input: &mut mainframe_db::idle_compaction_queue::QueuedInput,
    content: &str,
) -> Result<(), SendError> {
    if matches!(input.delivery, DeliveryState::Unconfirmed) {
        return Err(AdapterError::Unavailable(
            "Delivery is uncertain. Resolve this queued prompt before editing it.",
        )
        .into());
    }
    input.set_delivery(DeliveryState::Pending);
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
    Ok(())
}
