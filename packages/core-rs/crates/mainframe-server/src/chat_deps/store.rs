use super::*;
use mainframe_chat::config_transcripts::OwnedNativeSession;
use mainframe_chat::{chat_manager::ForkCreateInput, fork::PendingForkState};
use mainframe_db::chats::{ResultTotals, TurnResult};
use mainframe_db::idle_compaction::{begin, commands, markers, provenance, record};
use mainframe_db::idle_compaction_queue::{QueuePause, QueuedInput, pause};
use mainframe_db::session_moves::{SourceMove, get as moved_to};
use mainframe_db::{person_handoffs::is_prepared, session_move_requests::withdraw};
use mainframe_types::{
    adapter::DetectedPr,
    chat::TodoItem,
    chat_patch::ChatPatch,
    compaction::NativeCompactionRequest,
    context::{SessionMention, SkillFileEntry},
    project_bots::{RemoteSpecialist, TurnInstructions},
};

impl ChatStore for DaemonChatDeps {
    fn turn_instructions(&self, chat_id: &str) -> Result<Option<TurnInstructions>, SeamError> {
        super::store_queue::on_chat(&self.db, chat_id, |d, id| {
            match d.project_bots.turn_instructions(id)? {
                Some(turn) => Ok(Some(turn)),
                None => mainframe_db::shared_bots::turn_instructions(d.connection(), id),
            }
        })
    }

    fn keep_remote_specialists(
        &self,
        chat_id: &str,
        specialists: &[RemoteSpecialist],
    ) -> Result<(), SeamError> {
        let specialists = specialists.to_vec();
        super::store_queue::on_chat(&self.db, chat_id, move |d, id| {
            d.project_bots.set_remote_specialists(id, &specialists)
        })
    }
    fn idle_markers(&self, chat_id: &str) -> Result<Vec<ChatMessage>, SeamError> {
        super::store_queue::on_chat(&self.db, chat_id, |d, id| markers(d.connection(), id))
    }
    fn idle_commands(&self, chat_id: &str) -> Result<Vec<NativeCompactionRequest>, SeamError> {
        super::store_queue::on_chat(&self.db, chat_id, |d, id| commands(d.connection(), id))
    }

    fn idle_queue_pause(&self, chat_id: &str) -> Result<Option<QueuePause>, SeamError> {
        super::store_queue::on_chat(&self.db, chat_id, |d, id| pause(d.connection(), id))
    }
    fn idle_queue_admit_results(&self, chat_id: &str) -> Result<(), SeamError> {
        use mainframe_db::idle_compaction_queue::admit_results;
        super::store_queue::on_chat(&self.db, chat_id, |d, id| admit_results(d.connection(), id))
    }
    fn idle_queue_set_pause(&self, chat_id: &str, reason: Option<&str>) -> Result<(), SeamError> {
        super::store_queue::set_pause(&self.db, chat_id, reason)
    }

    fn idle_queue_put(&self, chat_id: &str, input: &QueuedInput) -> Result<(), SeamError> {
        super::store_queue::put(&self.db, chat_id, input)
    }
    fn enqueue_task_result(&self, chat_id: &str, input: &QueuedInput) -> Result<bool, SeamError> {
        super::store_queue::enqueue_task_result(&self.db, chat_id, input)
    }

    fn idle_queue_replace(
        &self,
        chat_id: &str,
        previous: &str,
        input: &QueuedInput,
    ) -> Result<bool, SeamError> {
        super::store_queue::idle_queue_replace(&self.db, chat_id, previous, input)
    }
    fn idle_queue_put_back(&self, chat_id: &str, input: &QueuedInput) -> Result<bool, SeamError> {
        super::store_queue::put_back(&self.db, chat_id, input)
    }
    fn idle_queue_list(&self, chat_id: &str) -> Result<Vec<QueuedInput>, SeamError> {
        super::store_queue::idle_queue_list(&self.db, chat_id)
    }
    fn idle_queue_chat_ids(&self) -> Result<Option<std::collections::HashSet<String>>, SeamError> {
        super::store_queue::idle_queue_chat_ids(&self.db).map(Some)
    }
    fn idle_queue_remove(&self, chat_id: &str, uuid: &str) -> Result<bool, SeamError> {
        super::store_queue::take(&self.db, chat_id, uuid, false)
    }
    fn idle_queue_discard(&self, chat_id: &str, uuid: &str) -> Result<bool, SeamError> {
        super::store_queue::take(&self.db, chat_id, uuid, true)
    }
    fn idle_queue_reconcile_result(
        &self,
        chat_id: &str,
        read: &QueuedInput,
        action: mainframe_db::idle_compaction_queue::ResultAction,
    ) -> Result<Option<mainframe_db::idle_compaction_queue::ResultChange>, SeamError> {
        super::store_queue::reconcile_result(&self.db, chat_id, read, action)
    }

    fn idle_run_begin(&self, chat_id: &str, generation: &str) -> Result<(), SeamError> {
        let generation = generation.to_owned();
        super::store_queue::on_chat(&self.db, chat_id, move |d, id| {
            begin(d.connection(), id, &generation)
        })
    }
    fn idle_run_complete(
        &self,
        chat_id: &str,
        generation: &str,
        at: Option<i64>,
    ) -> Result<(), SeamError> {
        let (chat_id, generation) = (chat_id.to_owned(), generation.to_owned());
        self.db
            .call_blocking(move |d| {
                mainframe_db::idle_compaction::complete(d.connection(), &chat_id, &generation, at)
            })
            .map_err(SeamError::new)
    }
    fn idle_run_get(
        &self,
        chat_id: &str,
    ) -> Result<Option<mainframe_db::idle_compaction::RealRun>, SeamError> {
        use mainframe_db::idle_compaction::get;
        super::store_queue::on_chat(&self.db, chat_id, |d, id| get(d.connection(), id))
    }
    fn session_move(&self, chat_id: &str) -> Result<Option<SourceMove>, SeamError> {
        super::store_queue::on_chat(&self.db, chat_id, |d, id| moved_to(d.connection(), id))
    }
    fn handing_over(&self, chat_id: &str) -> Result<bool, SeamError> {
        super::store_queue::on_chat(&self.db, chat_id, |d, id| is_prepared(d.connection(), id))
    }
    fn removed_bot(&self, chat_id: &str) -> Result<Option<String>, SeamError> {
        super::store_queue::on_chat(&self.db, chat_id, |d, id| d.project_bots.removed_bot(id))
    }
    fn placed_bot(&self, chat_id: &str) -> Result<Option<String>, SeamError> {
        super::store_queue::on_chat(&self.db, chat_id, |d, id| d.project_bots.placed_name(id))
    }
    fn withdraw_move_request(&self, chat_id: &str) -> Result<bool, SeamError> {
        super::store_queue::on_chat(&self.db, chat_id, |d, id| withdraw(d.connection(), id))
    }
    fn chats_awaiting_decision(&self) -> Result<std::collections::HashSet<String>, SeamError> {
        super::store_queue::chats_awaiting_decision(&self.db)
    }
    fn idle_run_claim(
        &self,
        chat_id: &str,
        generation: &str,
        request: &mainframe_types::compaction::NativeCompactionRequest,
    ) -> Result<bool, SeamError> {
        let (chat_id, generation, request) =
            (chat_id.to_owned(), generation.to_owned(), request.clone());
        self.db
            .call_blocking(move |d| {
                mainframe_db::idle_compaction::claim(
                    d.connection(),
                    &chat_id,
                    &generation,
                    &request,
                )
            })
            .map_err(SeamError::new)
    }
    fn idle_record(
        &self,
        chat_id: &str,
        metadata: &mainframe_types::compaction::CompactionMetadata,
    ) -> Result<bool, SeamError> {
        let metadata = metadata.clone();
        super::store_queue::on_chat(&self.db, chat_id, move |d, id| {
            record(d.connection(), id, &metadata)
        })
    }
    fn idle_provenance(
        &self,
        chat_id: &str,
    ) -> Result<Vec<mainframe_types::compaction::CompactionMetadata>, SeamError> {
        super::store_queue::on_chat(&self.db, chat_id, |d, id| provenance(d.connection(), id))
    }

    fn chats_create(&self, new_chat: &NewChat) -> Result<Chat, SeamError> {
        self.db.chats_create(&NewChat {
            scratch_root: Some(self.data_dir.join("scratch").to_string_lossy().into_owned()),
            ..new_chat.clone()
        })
    }
    fn chats_create_private_fork(
        &self,
        new_chat: &NewChat,
        fork: &mainframe_types::private_fork::NewPrivateFork,
    ) -> Result<mainframe_types::private_fork::PrivateForkOutcome, SeamError> {
        self.db.chats_create_private_fork(new_chat, fork)
    }
    fn segment_store(&self) -> Option<&dyn mainframe_chat::segments::SegmentStore> {
        Some(self)
    }
    fn owned_native_sessions(&self, chat_id: &str) -> Result<Vec<OwnedNativeSession>, SeamError> {
        self.db.owned_native_sessions(chat_id)
    }
    fn set_native_session_file_path(&self, native_ref: &str, path: &str) -> Result<(), SeamError> {
        self.db.set_native_session_file_path(native_ref, path)
    }
    fn chats_get(&self, id: &str) -> Result<Option<Chat>, SeamError> {
        self.db.chats_get(id)
    }
    fn chats_delete(&self, chat_id: &str) -> Result<(), SeamError> {
        self.db.chats_delete(chat_id)
    }
    fn chats_mark_deleted(&self, chat_id: &str) -> Result<bool, SeamError> {
        self.db.chats_mark_deleted(chat_id)
    }
    fn chats_update(&self, chat_id: &str, patch: &ChatPatch) -> Result<(), SeamError> {
        self.db.chats_update(chat_id, patch)
    }
    fn start_task(&self, chat_id: &str) -> Result<Option<String>, SeamError> {
        self.db.start_task(chat_id)
    }
    fn record_claude_result(
        &self,
        chat_id: &str,
        session_id: &str,
        turn: &TurnResult,
    ) -> Result<ResultTotals, SeamError> {
        self.db.record_claude_result(chat_id, session_id, turn)
    }
    fn chats_list(&self, project_id: &str) -> Result<Vec<Chat>, SeamError> {
        self.db.chats_list(project_id)
    }
    fn chats_list_all(&self) -> Result<Vec<Chat>, SeamError> {
        self.db.chats_list_all()
    }
    fn chats_list_filtered(
        &self,
        project_id: Option<&str>,
        tags_all: Option<&[String]>,
        has_worktree: bool,
        include_archived: bool,
        include_temporary: bool,
    ) -> Result<Vec<Chat>, SeamError> {
        self.db.chats_list_filtered(
            project_id,
            tags_all,
            has_worktree,
            include_archived,
            include_temporary,
        )
    }
    fn chats_reset_working_to_idle(&self, at: i64) -> Result<i64, SeamError> {
        self.db.chats_reset_working_to_idle(at)
    }
    fn chats_stopped(&self) -> Result<Vec<String>, SeamError> {
        self.db.chats_stopped()
    }
    fn chats_add_mention(&self, chat_id: &str, mention: &SessionMention) -> Result<(), SeamError> {
        self.db.chats_add_mention(chat_id, mention)
    }
    fn add_plan_file(&self, chat_id: &str, file_path: &str) -> Result<bool, SeamError> {
        self.db.add_plan_file(chat_id, file_path)
    }
    fn add_skill_file(&self, chat_id: &str, entry: &SkillFileEntry) -> Result<bool, SeamError> {
        self.db.add_skill_file(chat_id, entry)
    }
    fn update_todos(&self, chat_id: &str, todos: &[TodoItem]) -> Result<(), SeamError> {
        self.db.update_todos(chat_id, todos)
    }
    fn add_detected_prs(
        &self,
        chat_id: &str,
        prs: &[DetectedPr],
    ) -> Result<Vec<DetectedPr>, SeamError> {
        self.db.add_detected_prs(chat_id, prs)
    }
    fn get_dismissed_worktrees(&self, _chat_id: &str) -> Result<Vec<String>, SeamError> {
        self.db.get_dismissed_worktrees(_chat_id)
    }
    fn add_dismissed_worktree(&self, chat_id: &str, path: &str) -> Result<bool, SeamError> {
        self.db.add_dismissed_worktree(chat_id, path)
    }
    fn chats_clear_session(&self, chat_id: &str) -> Result<(), SeamError> {
        self.db.chats_clear_session(chat_id)
    }
    fn chats_clear_worktree(&self, chat_id: &str) -> Result<(), SeamError> {
        self.db.chats_clear_worktree(chat_id)
    }
    fn mark_context_lost(&self, chat_id: &str, context_lost_at: &str) -> Result<(), SeamError> {
        self.db.mark_context_lost(chat_id, context_lost_at)
    }
    fn create_fork(&self, insert: &ForkCreateInput) -> Result<Chat, SeamError> {
        self.db.create_fork(insert)
    }
    fn get_pending_fork(&self, chat_id: &str) -> Result<Option<PendingForkState>, SeamError> {
        self.db.get_pending_fork(chat_id)
    }
    fn clear_pending_fork(&self, chat_id: &str) -> Result<(), SeamError> {
        self.db.clear_pending_fork(chat_id)
    }
    fn chats_find_or_create_side_chat(&self, parent: &Chat) -> Result<(Chat, bool), SeamError> {
        self.db.chats_find_or_create_side_chat(parent)
    }
    fn get_imported_session_ids(&self) -> Result<Vec<String>, SeamError> {
        self.db.get_imported_session_ids()
    }
    fn find_by_external_session_id(&self, session_id: &str) -> Result<Option<Chat>, SeamError> {
        self.db.find_by_external_session_id(session_id)
    }
}
