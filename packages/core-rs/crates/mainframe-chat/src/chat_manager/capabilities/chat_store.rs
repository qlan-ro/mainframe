use super::*;
use crate::config_transcripts::OwnedNativeSession;
use mainframe_db::chats::{ResultTotals, TurnResult};

/// Why a chat takes no more input.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReadOnly {
    Moved,
    /// Its final copy is on its way to another member. Ends when they have it or the offer ends.
    HandingOver,
    /// The removed bot's name.
    Removed(String),
}

pub trait ChatStore: Send + Sync {
    fn chats_create_private_fork(
        &self,
        _new_chat: &NewChat,
        _fork: &mainframe_types::private_fork::NewPrivateFork,
    ) -> Result<mainframe_types::private_fork::PrivateForkOutcome, SeamError> {
        Err(SeamError::msg("Private forks are unavailable"))
    }

    /// A bot chat's instructions for each turn; `None` for any other chat.
    fn turn_instructions(
        &self,
        _chat_id: &str,
    ) -> Result<Option<mainframe_types::project_bots::TurnInstructions>, SeamError> {
        Ok(None)
    }

    /// Whom on the person's other workers a coordinator in this chat can propose.
    fn keep_remote_specialists(
        &self,
        _chat_id: &str,
        _specialists: &[mainframe_types::project_bots::RemoteSpecialist],
    ) -> Result<(), SeamError> {
        Ok(())
    }

    /// Starts the chat's private task; returns when, if this call did.
    fn start_task(&self, _chat_id: &str) -> Result<Option<String>, SeamError> {
        Ok(None)
    }

    fn idle_markers(&self, _chat_id: &str) -> Result<Vec<ChatMessage>, SeamError> {
        Ok(Vec::new())
    }

    fn idle_commands(
        &self,
        _chat_id: &str,
    ) -> Result<Vec<mainframe_types::compaction::NativeCompactionRequest>, SeamError> {
        Ok(Vec::new())
    }

    /// The destination this chat moved to; a moved chat accepts no input.
    fn session_move(
        &self,
        _chat_id: &str,
    ) -> Result<Option<mainframe_db::session_moves::SourceMove>, SeamError> {
        Ok(None)
    }

    /// Whether the chat's final copy is on its way to another member; it accepts no input until that ends.
    fn handing_over(&self, _chat_id: &str) -> Result<bool, SeamError> {
        Ok(false)
    }

    /// The name of the removed bot whose chat this is; it accepts no input.
    fn removed_bot(&self, _chat_id: &str) -> Result<Option<String>, SeamError> {
        Ok(None)
    }

    /// What a notice calls the bot whose own chat this is; `None` for any other chat.
    fn placed_bot(&self, _chat_id: &str) -> Result<Option<String>, SeamError> {
        Ok(None)
    }

    /// Why this chat takes no more input; `None` while it does.
    fn read_only(&self, chat_id: &str) -> Result<Option<ReadOnly>, SeamError> {
        if self.session_move(chat_id)?.is_some() {
            return Ok(Some(ReadOnly::Moved));
        }
        if self.handing_over(chat_id)? {
            return Ok(Some(ReadOnly::HandingOver));
        }
        Ok(self.removed_bot(chat_id)?.map(ReadOnly::Removed))
    }

    /// Withdraws the move the chat's agent suggested, if one waits; returns whether it did.
    fn withdraw_move_request(&self, _chat_id: &str) -> Result<bool, SeamError> {
        Ok(false)
    }

    /// Chats where a proposal or a suggested move waits for the user.
    fn chats_awaiting_decision(&self) -> Result<std::collections::HashSet<String>, SeamError> {
        Ok(Default::default())
    }

    fn idle_queue_pause(
        &self,
        _chat_id: &str,
    ) -> Result<Option<mainframe_db::idle_compaction_queue::QueuePause>, SeamError> {
        Ok(None)
    }
    fn idle_queue_set_pause(&self, _chat_id: &str, _reason: Option<&str>) -> Result<(), SeamError> {
        Ok(())
    }
    /// Lets task results past the chat's current pause.
    fn idle_queue_admit_results(&self, _chat_id: &str) -> Result<(), SeamError> {
        Ok(())
    }

    fn idle_queue_put(
        &self,
        _chat_id: &str,
        _input: &mainframe_db::idle_compaction_queue::QueuedInput,
    ) -> Result<(), SeamError> {
        Err(SeamError::msg("maintenance queue unavailable"))
    }
    /// Queues a task result and marks its owed tasks `queued`; `false` when none is owed.
    fn enqueue_task_result(
        &self,
        chat_id: &str,
        input: &mainframe_db::idle_compaction_queue::QueuedInput,
    ) -> Result<bool, SeamError> {
        self.idle_queue_put(chat_id, input)?;
        Ok(true)
    }

    fn idle_queue_replace(
        &self,
        _chat_id: &str,
        _previous: &str,
        _input: &mainframe_db::idle_compaction_queue::QueuedInput,
    ) -> Result<bool, SeamError> {
        Ok(false)
    }
    /// Puts `input` back only while its row is still Unconfirmed by the
    /// dispatch attempt `input` carries; `false` when the row moved on.
    fn idle_queue_put_back(
        &self,
        _chat_id: &str,
        _input: &mainframe_db::idle_compaction_queue::QueuedInput,
    ) -> Result<bool, SeamError> {
        Ok(false)
    }
    fn idle_queue_list(
        &self,
        _chat_id: &str,
    ) -> Result<Vec<mainframe_db::idle_compaction_queue::QueuedInput>, SeamError> {
        Ok(Vec::new())
    }
    /// Chats with queued idle input, so a listing skips `idle_queue_list` for
    /// the rest; `None` makes callers ask per chat.
    fn idle_queue_chat_ids(&self) -> Result<Option<std::collections::HashSet<String>>, SeamError> {
        Ok(None)
    }
    /// Removes a row its provider took; its queued tasks are delivered.
    fn idle_queue_remove(&self, _chat_id: &str, _uuid: &str) -> Result<bool, SeamError> {
        Ok(false)
    }
    /// Removes a row that never went out; its queued tasks are dropped.
    fn idle_queue_discard(&self, chat_id: &str, uuid: &str) -> Result<bool, SeamError> {
        self.idle_queue_remove(chat_id, uuid)
    }
    /// Claims or acknowledges an unsent result only while its stored contents still match.
    fn idle_queue_reconcile_result(
        &self,
        _chat_id: &str,
        _read: &mainframe_db::idle_compaction_queue::QueuedInput,
        _action: mainframe_db::idle_compaction_queue::ResultAction,
    ) -> Result<Option<mainframe_db::idle_compaction_queue::ResultChange>, SeamError> {
        Err(SeamError::msg("maintenance queue unavailable"))
    }

    fn idle_run_begin(&self, _chat_id: &str, _generation: &str) -> Result<(), SeamError> {
        Ok(())
    }
    fn idle_run_complete(
        &self,
        _chat_id: &str,
        _generation: &str,
        _at: Option<i64>,
    ) -> Result<(), SeamError> {
        Ok(())
    }
    fn idle_run_get(
        &self,
        _chat_id: &str,
    ) -> Result<Option<mainframe_db::idle_compaction::RealRun>, SeamError> {
        Ok(None)
    }
    fn idle_run_claim(
        &self,
        _chat_id: &str,
        _generation: &str,
        _request: &mainframe_types::compaction::NativeCompactionRequest,
    ) -> Result<bool, SeamError> {
        Ok(false)
    }
    fn idle_record(
        &self,
        _chat_id: &str,
        _metadata: &mainframe_types::compaction::CompactionMetadata,
    ) -> Result<bool, SeamError> {
        Ok(false)
    }
    fn idle_provenance(
        &self,
        _chat_id: &str,
    ) -> Result<Vec<mainframe_types::compaction::CompactionMetadata>, SeamError> {
        Ok(Vec::new())
    }

    fn owned_native_sessions(&self, chat_id: &str) -> Result<Vec<OwnedNativeSession>, SeamError>;

    fn set_native_session_file_path(&self, native_ref: &str, path: &str) -> Result<(), SeamError>;

    fn chats_get(&self, id: &str) -> Result<Option<Chat>, SeamError>;

    fn chats_create(&self, new_chat: &NewChat) -> Result<Chat, SeamError>;

    fn chats_delete(&self, chat_id: &str) -> Result<(), SeamError>;

    /// Whether this call soft-deleted the chat (`session/delete`).
    fn chats_mark_deleted(&self, chat_id: &str) -> Result<bool, SeamError>;

    fn chats_update(&self, chat_id: &str, patch: &ChatPatch) -> Result<(), SeamError>;

    fn record_claude_result(
        &self,
        chat_id: &str,
        session_id: &str,
        turn: &TurnResult,
    ) -> Result<ResultTotals, SeamError>;
    fn chats_list(&self, project_id: &str) -> Result<Vec<Chat>, SeamError>;

    fn chats_list_all(&self) -> Result<Vec<Chat>, SeamError>;

    fn chats_list_filtered(
        &self,
        project_id: Option<&str>,
        tags_all: Option<&[String]>,
        has_worktree: bool,
        include_archived: bool,
        include_temporary: bool,
    ) -> Result<Vec<Chat>, SeamError>;

    /// Marks the chats a restart at `at` cut off; how many there were.
    fn chats_reset_working_to_idle(&self, at: i64) -> Result<i64, SeamError>;
    /// Active chats a limit or a restart stopped.
    fn chats_stopped(&self) -> Result<Vec<String>, SeamError>;

    fn chats_add_mention(&self, chat_id: &str, mention: &SessionMention) -> Result<(), SeamError>;

    fn add_plan_file(&self, chat_id: &str, file_path: &str) -> Result<bool, SeamError>;

    fn add_skill_file(&self, chat_id: &str, entry: &SkillFileEntry) -> Result<bool, SeamError>;

    fn update_todos(&self, chat_id: &str, todos: &[TodoItem]) -> Result<(), SeamError>;

    fn add_detected_prs(
        &self,
        chat_id: &str,
        prs: &[DetectedPr],
    ) -> Result<Vec<DetectedPr>, SeamError>;

    fn get_dismissed_worktrees(&self, _chat_id: &str) -> Result<Vec<String>, SeamError>;

    fn add_dismissed_worktree(
        &self,
        _chat_id: &str,
        _worktree_path: &str,
    ) -> Result<bool, SeamError>;

    fn chats_clear_session(&self, chat_id: &str) -> Result<(), SeamError>;

    fn chats_clear_worktree(&self, chat_id: &str) -> Result<(), SeamError>;

    fn mark_context_lost(&self, chat_id: &str, context_lost_at: &str) -> Result<(), SeamError>;

    fn create_fork(&self, insert: &ForkCreateInput) -> Result<Chat, SeamError>;

    fn get_pending_fork(&self, chat_id: &str) -> Result<Option<PendingForkState>, SeamError>;

    fn clear_pending_fork(&self, chat_id: &str) -> Result<(), SeamError>;

    fn chats_find_or_create_side_chat(&self, parent: &Chat) -> Result<(Chat, bool), SeamError>;

    fn get_imported_session_ids(&self) -> Result<Vec<String>, SeamError>;

    fn find_by_external_session_id(&self, session_id: &str) -> Result<Option<Chat>, SeamError>;

    fn segment_store(&self) -> Option<&dyn crate::segments::SegmentStore>;
}
