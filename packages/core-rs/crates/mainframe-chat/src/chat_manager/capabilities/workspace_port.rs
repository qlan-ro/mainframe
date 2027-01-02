use super::*;

pub trait WorkspacePort: Send + Sync {
    fn relocate_transcript<'a>(
        &'a self,
        adapter_id: &'a str,
        session_id: &'a str,
        old_dir: &'a str,
        new_dir: &'a str,
    ) -> BoxFuture<'a, Result<Option<String>, mainframe_adapter_api::AdapterError>>;

    fn branch_exists<'a>(&'a self, project: &'a str, branch: &'a str) -> BoxFuture<'a, bool> {
        Box::pin(mainframe_services::workspace::branch_exists(
            project, branch,
        ))
    }

    fn add_worktree<'a>(
        &'a self,
        project: &'a str,
        path: &'a str,
        branch: &'a str,
    ) -> BoxFuture<'a, Result<(), SeamError>> {
        Box::pin(async move {
            mainframe_services::workspace::add_worktree_for_branch(project, path, branch)
                .await
                .map_err(SeamError::new)
        })
    }

    fn remove_scratch_dir<'a>(
        &'a self,
        scratch_path: &'a str,
    ) -> BoxFuture<'a, Result<(), SeamError>>;

    fn write_workspace_trust<'a>(
        &'a self,
        project_path: &'a str,
    ) -> BoxFuture<'a, Result<(), SeamError>>;

    fn attachment_delete_chat<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, ()>;

    fn process_attachments<'a>(
        &'a self,
        chat_id: &'a str,
        attachment_ids: &'a [String],
    ) -> BoxFuture<'a, ProcessedAttachments>;

    fn kill_tasks_for_chat<'a>(
        &'a self,
        chat_id: &'a str,
        worktree_path: Option<String>,
        session: Option<Arc<dyn AdapterSession>>,
    ) -> BoxFuture<'a, ()>;

    /// Never forced: a worktree or branch holding unsaved work, or ignored files not in `agreed`, is kept.
    fn remove_worktree<'a>(
        &'a self,
        project_path: &'a str,
        worktree_path: &'a str,
        branch_name: Option<&'a str>,
        agreed: &'a mainframe_services::workspace::AgreedLoss,
    ) -> BoxFuture<'a, mainframe_services::workspace::WorktreeRemoval>;

    fn stop_launch_processes<'a>(
        &'a self,
        project_id: &'a str,
        effective_path: &'a str,
    ) -> Option<BoxFuture<'a, ()>>;

    /// Whether a launch process still runs that a session with no saved chat
    /// started at or after `since`, a chat's `created_at`.
    fn unsent_session_launched(&self, project_id: &str, effective_path: &str, since: &str) -> bool;

    /// Whether a launch process runs in the folder or `chat_id` holds a tunnel.
    fn serves(&self, project_id: &str, effective_path: &str, chat_id: &str) -> bool;

    fn stop_scope_tunnels<'a>(
        &'a self,
        project_id: &'a str,
        effective_path: &'a str,
    ) -> Option<BoxFuture<'a, ()>>;

    fn get_session_context<'a>(
        &'a self,
        chat_id: &'a str,
        project_path: &'a str,
        session: Option<Arc<dyn AdapterSession>>,
        adapter_id: Option<String>,
    ) -> BoxFuture<'a, Result<SessionContext, SeamError>>;

    fn is_working_tree_dirty<'a>(&'a self, project_path: &'a str) -> BoxFuture<'a, bool>;

    fn extract_mentions_from_text(&self, chat_id: &str, text: &str) -> Result<bool, SeamError>;

    /// `git worktree list` for the project. Defaults to the real git call; a
    /// fake overrides it.
    fn list_worktrees<'a>(
        &'a self,
        project_path: &'a str,
    ) -> BoxFuture<'a, Vec<mainframe_services::workspace::WorktreeEntry>> {
        Box::pin(async move { mainframe_services::workspace::get_worktrees(project_path).await })
    }
}
