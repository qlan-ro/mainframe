use super::*;

impl ChatManager {
    /// Command dispatch: store and emit the user's text, title the chat, hand the
    /// command to the adapter (wrapped for mainframe-source commands), mark working.
    pub(in crate::chat_manager) async fn dispatch_command(
        &self,
        cmd: CommandMeta,
        post: &Arc<Mutex<ActiveChat>>,
        session: &Arc<dyn AdapterSession>,
        chat_id: &str,
        content: &str,
        handoff: Option<&str>,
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
            HashMap::new(),
            None,
            None,
        );
        self.assign_initial_title(post, chat_id, content);

        let result = if cmd.source == "mainframe" {
            let resolved_args = cmd
                .args
                .clone()
                .or_else(|| find_mainframe_command(&cmd.name).and_then(|c| c.prompt_template));
            let wrapped = wrap_mainframe_command(&cmd.name, resolved_args.as_deref());
            session
                .send_message(with_handoff(handoff, wrapped), Vec::new(), None)
                .await
        } else {
            session
                .send_command(cmd.name.clone(), cmd.args.clone())
                .await
        };
        if let Err(error) = result {
            let error = SendError::from(error);
            if error.never_delivered() {
                self.shared
                    .messages
                    .lock_recover()
                    .remove_by_id(chat_id, &message.id);
                self.event_handler.emit_display(chat_id);
            }
            return Err(error);
        }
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
