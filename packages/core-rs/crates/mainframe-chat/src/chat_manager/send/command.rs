use super::*;
use crate::chat_manager::send_entry::LiveSession;

impl ChatManager {
    /// Command dispatch: store and emit the user's text, title the chat, hand the
    /// command to the adapter (wrapped for mainframe-source commands), mark working.
    pub(in crate::chat_manager) async fn dispatch_command(
        &self,
        cmd: CommandMeta,
        (post, session): &LiveSession,
        chat_id: &str,
        content: &str,
        handoff: Option<&str>,
        message_id: Option<&str>,
    ) -> Result<(), SendError> {
        // A command dispatched while another turn is already running is not a
        // turn start — a turn is already in progress. Only a command sent to a
        // free chat opens one.
        let was_working =
            post.lock_recover().chat.process_state == Some(Some(ProcessState::Working));
        let message = self.store_user_message(
            chat_id,
            vec![MessageContent::Leaf(LeafContent::Text {
                text: content.to_string(),
                parent_tool_use_id: None,
            })],
            HashMap::from([("provisional".to_owned(), serde_json::json!(true))]),
            None,
            message_id.map(str::to_owned),
        );
        self.assign_initial_title(post, chat_id, content);

        if let Err(error) = hand_over(session, &cmd, handoff, &message.id).await {
            let error = SendError::from(error);
            if error.never_delivered() {
                self.shared
                    .messages
                    .lock_recover()
                    .remove_by_id(chat_id, &message.id);
                self.event_handler.emit_display(chat_id);
            } else {
                self.reveal_send(chat_id, &message.id);
            }
            return Err(error);
        }
        self.reveal_send(chat_id, &message.id);
        let now = now_iso8601();
        self.set_working(post, &now);
        // Commands are never queued behind a running turn, so acceptance
        // (send_entry.rs) and start are the same moment — UNLESS a turn was
        // already running: the command still bypasses the queue and runs
        // immediately, but that turn already started, so re-announcing it
        // would be a spurious running transition.
        if !was_working {
            self.event_handler
                .notify_chat_surface(self.shared.turn_started_event(chat_id));
        }
        Ok(())
    }
}

/// Mainframe-source commands go out as a wrapped message under the stored
/// message's id: the built-in's template, then any input the user typed
/// after the name. The rest are the CLI's own commands.
async fn hand_over(
    session: &Arc<dyn AdapterSession>,
    cmd: &CommandMeta,
    handoff: Option<&str>,
    message_id: &str,
) -> Result<(), AdapterError> {
    if cmd.source != "mainframe" {
        return session
            .send_command(cmd.name.clone(), cmd.args.clone())
            .await;
    }
    let template = find_mainframe_command(&cmd.name).and_then(|c| c.prompt_template);
    let body = match (template, cmd.args.as_deref()) {
        (Some(template), Some(input)) => Some(format!("{template}\n\nThe user added:\n{input}")),
        (template, input) => template.or_else(|| input.map(str::to_owned)),
    };
    let wrapped = wrap_mainframe_command(&cmd.name, body.as_deref());
    let uuid = Some(message_id.to_owned());
    session
        .send_message(with_handoff(handoff, wrapped), Vec::new(), uuid)
        .await
}
