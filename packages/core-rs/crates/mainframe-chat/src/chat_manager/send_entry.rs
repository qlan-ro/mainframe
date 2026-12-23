//! The message send path + CLI-owned queue delegations off the `ChatManager` facade.
use super::*;
use mainframe_types::sync::LockExt as _;

pub(super) type LiveSession = (Arc<Mutex<ActiveChat>>, Arc<dyn AdapterSession>);

impl ChatManager {
    pub async fn send_message(
        &self,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
        command: Option<CommandMeta>,
    ) -> Result<(), SendError> {
        self.send_message_with_queue_id(chat_id, content, attachment_ids, command)
            .await
            .map(|_| ())
    }

    pub async fn send_message_with_queue_id(
        &self,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
        command: Option<CommandMeta>,
    ) -> Result<Option<String>, SendError> {
        let invocation = command.map(Invocation::Builtin);
        let message = NewMessage::default();
        self.send_turn(chat_id, content, attachment_ids, invocation, false, message)
            .await
    }

    /// `message` is the user message to store: its id, when the caller chose
    /// one, and what it shows when that is more than `content`.
    pub(super) async fn send_turn(
        &self,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
        invocation: Option<Invocation>,
        plan_restart: bool,
        message: NewMessage<'_>,
    ) -> Result<Option<String>, SendError> {
        // Register before reading any registry/cache state; the guard drops on
        // every return path below, `?` included.
        let _send_guard = self.lifecycle.begin_send(chat_id).await;
        let _input = self
            .handoff_locks
            .acquire(&format!("maintenance:{chat_id}"))
            .await;
        self.admit_message(chat_id)?;
        if !plan_restart
            && let Some(queued_id) = self
                .enqueue_when_reserved(
                    chat_id,
                    content,
                    attachment_ids,
                    invocation.as_ref(),
                    message,
                )
                .await?
        {
            return Ok(Some(queued_id));
        }
        let Some((live, handoff)) = self.prepare_send(chat_id, content, attachment_ids).await?
        else {
            if plan_restart {
                return Err(SendError::NotRunning(chat_id.to_string()));
            }
            return Ok(None);
        };
        let (post, _) = &live;
        info!(chat_id, "user message sent");
        self.mark_turn_accepted(post, chat_id)?;
        self.admit_results_past_pause(chat_id).await;

        let typed = Typed {
            content,
            attachment_ids,
            message,
        };
        self.send_live(&live, chat_id, typed, invocation, handoff.as_deref())
            .await
    }

    async fn prepare_send(
        &self,
        chat_id: &str,
        content: &str,
        attachment_ids: Option<&[String]>,
    ) -> Result<Option<(LiveSession, Option<String>)>, SendError> {
        let chat = self.get_chat(chat_id);
        if let Some(chat) = &chat
            && chat.bound_project_path.is_some()
            && chat.worktree_path.is_none()
            && let Some(path) = &chat.missing_directory_path
        {
            return Err(AdapterError::ProjectDirMissing(path.clone()).into());
        }
        if let Some(chat) = &chat
            && chat.worktree_missing == Some(true)
        {
            let message = self.emit_worktree_missing_error(chat_id, chat).await;
            return Err(AdapterError::DeliveryRejected(message).into());
        }

        self.lifecycle
            .finish_closing_session(chat_id)
            .await
            .map_err(|error| {
                AdapterError::DeliveryRejected(format!(
                    "The previous session is still shutting down ({error}). Try again."
                ))
            })?;
        self.reset_transcript_if_orphaned(chat_id, chat.as_ref())
            .await?;

        self.lifecycle.wait_for_interrupt(chat_id).await;

        // Before the spawn: a returning session too full for a delta moves
        // the segment onto a fresh native session, which the spawn must see.
        let size = handoff_send::OutgoingSize {
            text_bytes: content.len() as u64,
            attachments: attachment_ids.map_or(0, |ids| ids.len() as u64),
        };
        let handoff = self.prepare_handoff(chat_id, size).await?;

        self.start_for_send(chat_id).await?;
        Ok(Some((self.require_live_session(chat_id)?, handoff)))
    }

    /// Refuses input to a read-only chat or one being archived or removed, before it is queued.
    pub(super) fn refuse_input(&self, chat_id: &str) -> Result<(), SendError> {
        self.refuse_if_read_only(chat_id)?;
        if !self.lifecycle.is_closing(chat_id) {
            return Ok(());
        }
        let closing = crate::lifecycle_manager::LifecycleError::Closing(chat_id.to_owned());
        Err(AdapterError::DeliveryRejected(closing.to_string()).into())
    }

    /// A start an archive holds off refuses the send instead of reporting the chat stopped.
    pub(super) async fn start_for_send(&self, chat_id: &str) -> Result<(), SendError> {
        use crate::lifecycle_manager::LifecycleError;
        if self.session_is_spawned(chat_id) {
            return Ok(());
        }
        let Err(error) = self.lifecycle.start_chat_result(chat_id).await else {
            return Ok(());
        };
        if let LifecycleError::Adapter(err @ AdapterError::ProjectDirMissing(_)) = error {
            return Err(err.into());
        }
        if let LifecycleError::Closing(_) = &error {
            return Err(AdapterError::DeliveryRejected(error.to_string()).into());
        }
        #[cfg(unix)]
        if let LifecycleError::Adapter(err @ AdapterError::Io(io)) = &error
            && mainframe_runtime::process::is_fd_exhaustion(io)
        {
            return Err(AdapterError::DeliveryRejected(err.to_string()).into());
        }
        self.lifecycle.emit_start_error(chat_id, &error);
        Ok(())
    }

    /// Stamp turn start (for `onResult`'s `turnDurationMs`) and tell the chat
    /// surface the manager has taken ownership of this prompt — accepted
    /// whether it dispatches immediately or lands behind a running turn
    /// (`send_plain_text`/`dispatch_command` fire the matching `TurnStarted`).
    pub(super) fn mark_turn_accepted(
        &self,
        post: &Arc<Mutex<ActiveChat>>,
        chat_id: &str,
    ) -> Result<(), SendError> {
        if !is_working(&post.lock_recover().chat) {
            let generation = nanoid::nanoid!();
            self.shared.deps.idle_run_begin(chat_id, &generation)?;
            post.lock_recover().real_run_generation = Some(generation);
        }
        post.lock_recover().turn_started_at = Some(now_ms());
        self.event_handler.notify_chat_surface(
            crate::chat_surface::ChatSurfaceEvent::TurnAccepted {
                chat_id: chat_id.to_string(),
            },
        );
        Ok(())
    }

    /// Loads any existing history into the cache FIRST: a cold or evicted
    /// chat's cache is empty, and appending straight into it would replace the
    /// whole transcript with just this one error message — the next resume
    /// snapshot then shows nothing else.
    async fn emit_worktree_missing_error(&self, chat_id: &str, chat: &Chat) -> String {
        let message = format!(
            "Worktree directory no longer exists: {}. Archive this session or recreate the worktree.",
            chat.worktree_path.as_deref().unwrap_or_default()
        );
        self.get_messages(chat_id).await;
        let error_msg = self
            .shared
            .messages
            .lock_recover()
            .create_transient_message(
                chat_id,
                ChatMessageType::Error,
                vec![MessageContent::Node(
                    mainframe_types::chat::MessageContentNode::Error {
                        message: message.clone(),
                        parent_tool_use_id: None,
                    },
                )],
                None,
            );
        self.shared
            .messages
            .lock_recover()
            .append(chat_id, error_msg);
        self.event_handler.emit_display(chat_id);
        message
    }

    pub(super) fn session_is_spawned(&self, chat_id: &str) -> bool {
        self.is_chat_running(chat_id)
    }

    // Transcript gone + no live CLI: `--resume` would target a dead session id.
    // Apply the same reset as the card's "Continue here" so this send spawns fresh.
    async fn reset_transcript_if_orphaned(
        &self,
        chat_id: &str,
        chat: Option<&Chat>,
    ) -> Result<(), SendError> {
        let transcript_missing = chat.and_then(|c| c.transcript_missing).unwrap_or(false);
        if transcript_missing && !self.session_is_spawned(chat_id) {
            self.continue_here(chat_id).await?;
        }
        Ok(())
    }

    pub(super) fn require_live_session(&self, chat_id: &str) -> Result<LiveSession, SendError> {
        let post = self
            .get_active(chat_id)
            .ok_or_else(|| SendError::NotRunning(chat_id.to_string()))?;
        let session = {
            let guard = post.lock_recover();
            match guard.session.clone() {
                Some(s) if s.is_spawned() => s,
                _ => return Err(SendError::NotRunning(chat_id.to_string())),
            }
        };
        let bound = post.lock_recover().chat.bound_project_path.is_some();
        if bound && !is_directory_present(session.project_path()) {
            return Err(AdapterError::ProjectDirMissing(session.project_path().into()).into());
        }
        if let Some(error) = crate::chat_cwd::missing_inputs_error(&post.lock_recover().chat) {
            return Err(error.into());
        }
        Ok((post, session))
    }

    pub(super) fn set_working(&self, cell: &Arc<Mutex<ActiveChat>>, now: &str) {
        let chat_id = cell.lock_recover().chat.id.clone();
        let update = self.shared.prepare_live_update(
            &chat_id,
            &ChatPatch {
                process_state: Some(Some(ProcessState::Working)),
                updated_at: Some(now.to_owned()),
                ..Default::default()
            },
        );
        let chat = {
            let mut guard = cell.lock_recover();
            guard.chat.process_state = Some(Some(ProcessState::Working));
            guard.chat.updated_at = now.to_owned();
            guard.chat.clone()
        };
        update.emit(chat, None);
    }

    /// How many accepted prompts are queued behind this chat's running turn.
    pub fn queued_message_count(&self, chat_id: &str) -> usize {
        self.shared
            .queued_refs
            .lock_recover()
            .iter()
            .filter(|r| r.chat_id == chat_id)
            .count()
    }

    pub(super) fn find_ref(&self, chat_id: &str, message_id: &str) -> Option<QueuedMessageRef> {
        self.shared
            .queued_refs
            .lock_recover()
            .iter()
            .find(|r| r.chat_id == chat_id && r.message_id == message_id)
            .cloned()
    }
}
