use mainframe_automations::ports::{AgentPortError, WorktreeRequest};

use super::{DaemonAgentPort, step_error};

impl DaemonAgentPort {
    /// Step-provided base branch, else the project's current branch.
    async fn resolve_base_branch(
        &self,
        project_id: &str,
        requested: Option<&str>,
    ) -> Result<String, AgentPortError> {
        if let Some(base) = requested.filter(|s| !s.is_empty()) {
            return Ok(base.to_string());
        }
        let id = project_id.to_string();
        let path = self
            .db
            .call(move |d| Ok(d.projects.get(&id)?.map(|p| p.path)))
            .await
            .map_err(|err| AgentPortError(format!("project lookup failed: {err}")))?
            .ok_or_else(|| AgentPortError(format!("project not found: {project_id}")))?;
        self.git
            .for_project(path)
            .current_branch()
            .await
            .map_err(|err| AgentPortError(format!("cannot resolve a base branch: {err}")))
    }

    pub(super) async fn enter_worktree(
        &self,
        project_id: &str,
        chat_id: &str,
        worktree: &WorktreeRequest,
    ) -> Result<(), AgentPortError> {
        let base = self
            .resolve_base_branch(project_id, worktree.base_branch.as_deref())
            .await?;
        self.chats
            .enable_or_reuse_worktree(chat_id, &base, &worktree.branch_name)
            .await
            .map_err(step_error)
    }
}
