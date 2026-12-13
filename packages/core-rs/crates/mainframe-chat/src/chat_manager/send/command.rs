use super::*;
use crate::chat_manager::send_entry::LiveSession;

impl ChatManager {
    /// A built-in's dispatch: store and emit the user's text and attachments,
    /// title the chat, send the built-in's prompt under the stored message's
    /// id, mark working.
    pub(in crate::chat_manager) async fn dispatch_command(
        &self,
        cmd: CommandMeta,
        (post, session): &LiveSession,
        chat_id: &str,
        typed: Typed<'_>,
        handoff: Option<&str>,
    ) -> Result<(), SendError> {
        // A command dispatched while another turn is already running is not a
        // turn start — a turn is already in progress. Only a command sent to a
        // free chat opens one.
        let was_working =
            post.lock_recover().chat.process_state == Some(Some(ProcessState::Working));
        let outgoing = self
            .prepare_outgoing(chat_id, typed.content, typed.attachment_ids)
            .await;
        let message = self.store_user_message(
            chat_id,
            outgoing.message_content,
            HashMap::from([("provisional".to_owned(), serde_json::json!(true))]),
            typed.attachment_ids,
            typed.message_id.map(str::to_owned),
        );
        self.assign_initial_title(post, chat_id, typed.content);

        let text = with_handoff(handoff, builtin_prompt(&cmd, &outgoing.prefix));
        let sent = session.send_message(text, outgoing.images, Some(message.id.clone()));
        if let Err(error) = sent.await {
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

/// What the agent gets for a built-in: its template, then any input the user
/// typed after the name, wrapped; the text of attached files goes first.
pub(in crate::chat_manager) fn builtin_prompt(cmd: &CommandMeta, prefix: &str) -> String {
    let template = find_mainframe_command(&cmd.name).and_then(|c| c.prompt_template);
    let body = match (template, cmd.args.as_deref()) {
        (Some(template), Some(input)) => Some(format!("{template}\n\nThe user added:\n{input}")),
        (template, input) => template.or_else(|| input.map(str::to_owned)),
    };
    let wrapped = wrap_mainframe_command(&cmd.name, body.as_deref());
    if prefix.is_empty() {
        wrapped
    } else {
        format!("{prefix}\n\n{wrapped}")
    }
}
