use super::*;
use mainframe_runtime::sync::FlightClaim;
use mainframe_types::chat::Chat;

impl ChatConfigManager {
    pub(super) fn apply_worktree_update(
        &self,
        cell: &Arc<Mutex<ActiveChat>>,
        chat_id: &str,
        worktree_path: Option<String>,
        branch_name: Option<String>,
        base_branch: Option<String>,
        session_file_path: Option<String>,
    ) -> Result<(), ConfigError> {
        let update = self.shared.prepare_update(
            chat_id,
            &ChatPatch {
                worktree_path: Some(worktree_path.clone()),
                branch_name: Some(branch_name.clone()),
                base_branch: Some(base_branch.clone()),
                session_file_path: session_file_path.clone(),
                ..Default::default()
            },
        )?;
        let chat = {
            let mut guard = cell.lock_recover();
            guard.chat.worktree_path = worktree_path.clone();
            guard.chat.branch_name = branch_name;
            guard.chat.base_branch = base_branch;
            if session_file_path.is_some() {
                guard.chat.session_file_path = session_file_path;
            }
            guard.chat.clone()
        };
        update.emit(chat, None);
        self.worktree_offers
            .on_binding_changed(chat_id, worktree_path.as_deref());
        Ok(())
    }

    pub(super) async fn rebind_live_session(
        &self,
        cell: &Arc<Mutex<ActiveChat>>,
        chat_id: &str,
        rebind: LiveRebind<'_>,
    ) -> Result<(), ConfigError> {
        let held = self.lifecycle.hold_start(chat_id).await;
        let start = held.map_err(|closing| ConfigError::Refused(closing.to_string()))?;
        self.lifecycle.stop_chat(chat_id).await;

        let moved_transcript = match self.move_for_rebind(chat_id, &rebind).await {
            Ok(path) => path,
            Err(error) => {
                drop(start);
                self.lifecycle.start_chat(chat_id).await;
                return Err(error);
            }
        };

        let result = self.apply_worktree_update(
            cell,
            chat_id,
            Some(rebind.worktree_path.clone()),
            rebind.branch_name.clone(),
            rebind.base_branch.clone(),
            moved_transcript.clone(),
        );
        if result.is_err()
            && let Some(path) = moved_transcript
        {
            self.keep_moved_binding(
                cell,
                chat_id,
                rebind.worktree_path,
                rebind.branch_name,
                rebind.base_branch,
                path,
            );
        }
        self.move_side_chat(chat_id).await;
        drop(start);
        self.lifecycle.start_chat(chat_id).await;
        result
    }

    /// Keeps `parent_id`'s side chat idle until the claim drops, or refuses if it is busy.
    pub(crate) async fn claim_side_chat(
        &self,
        parent_id: &str,
    ) -> Result<Option<FlightClaim>, ConfigError> {
        let parent = self.shared.chat_or_db(parent_id);
        let Some(side_chat_id) = parent.and_then(|chat| chat.side_chat_id) else {
            return Ok(None);
        };
        self.lifecycle.load_chat(&side_chat_id).await;
        let Some(cell) = self.active_chat(&side_chat_id) else {
            return Ok(None);
        };
        self.try_claim_idle_config(&side_chat_id, &cell)
            .map(Some)
            .ok_or(ConfigError::ChatBusy)
    }

    /// A side chat works in its parent's directory. Its next message starts its CLI there.
    /// The caller holds `claim_side_chat`, so loading the side chat here would wait on itself.
    pub(crate) async fn move_side_chat(&self, parent_id: &str) {
        let Some(parent) = self.shared.chat_or_db(parent_id) else {
            return;
        };
        let Some(side_chat_id) = parent.side_chat_id.clone() else {
            return;
        };
        let Some(cell) = self.active_chat(&side_chat_id) else {
            return;
        };
        let side_chat = cell.lock_recover().chat.clone();
        if side_chat.worktree_path == parent.worktree_path {
            return;
        }
        self.lifecycle.stop_chat(&side_chat_id).await;
        let moved = match self.move_side_transcripts(&side_chat, &parent).await {
            Ok(transcript) => self.apply_worktree_update(
                &cell,
                &side_chat_id,
                parent.worktree_path,
                parent.branch_name,
                parent.base_branch,
                transcript,
            ),
            Err(error) => Err(ConfigError::TranscriptMoveFailed(error)),
        };
        if let Err(error) = moved {
            warn!(chat_id = side_chat_id, %error, "side chat did not follow its parent's worktree");
        }
    }

    async fn move_side_transcripts(
        &self,
        side_chat: &Chat,
        parent: &Chat,
    ) -> Result<Option<String>, RelocateError> {
        let deps = self.shared.deps.as_ref();
        let Some(project) = deps.chat_project_path(side_chat) else {
            return Ok(None);
        };
        relocate_transcripts(
            deps,
            &side_chat.id,
            ActiveSession {
                adapter_id: &side_chat.adapter_id,
                session_id: side_chat.vendor_session_id.as_deref(),
            },
            effective_dir(side_chat.worktree_path.as_deref(), &project),
            effective_dir(parent.worktree_path.as_deref(), &project),
        )
        .await
    }

    async fn move_for_rebind(
        &self,
        chat_id: &str,
        rebind: &LiveRebind<'_>,
    ) -> Result<Option<String>, ConfigError> {
        if let Some(old) = rebind.old_worktree
            && let Some(fut) = self
                .shared
                .deps
                .stop_launch_processes(rebind.project_id, old)
        {
            fut.await;
        }
        relocate_transcripts(
            self.shared.deps.as_ref(),
            chat_id,
            ActiveSession {
                adapter_id: rebind.active.adapter_id,
                session_id: rebind.active.session_id,
            },
            rebind.old_dir,
            &rebind.worktree_path,
        )
        .await
        .map_err(|error| {
            tracing::error!(chat_id, worktree_path = %rebind.worktree_path, %error,
                "failed to move session files; restarting the chat on its current binding");
            ConfigError::TranscriptMoveFailed(error)
        })
    }

    fn keep_moved_binding(
        &self,
        cell: &Arc<Mutex<ActiveChat>>,
        chat_id: &str,
        worktree_path: String,
        branch_name: Option<String>,
        base_branch: Option<String>,
        session_file_path: String,
    ) {
        let chat = {
            let mut guard = cell.lock_recover();
            guard.chat.worktree_path = Some(worktree_path.clone());
            guard.chat.branch_name = branch_name;
            guard.chat.base_branch = base_branch;
            guard.chat.session_file_path = Some(session_file_path);
            guard.chat.clone()
        };
        self.shared
            .prepare_live_update(
                chat_id,
                &ChatPatch {
                    worktree_path: Some(chat.worktree_path.clone()),
                    branch_name: Some(chat.branch_name.clone()),
                    base_branch: Some(chat.base_branch.clone()),
                    session_file_path: chat.session_file_path.clone(),
                    ..Default::default()
                },
            )
            .emit(chat, None);
        self.worktree_offers
            .on_binding_changed(chat_id, Some(&worktree_path));
    }
}
