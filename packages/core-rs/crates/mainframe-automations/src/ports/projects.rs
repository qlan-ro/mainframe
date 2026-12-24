use mainframe_types::BoxFuture;

#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct ProjectRootError(pub String);

pub trait ProjectRegistry: Send + Sync {
    /// Resolve an explicit project or the initial project for an unscoped run.
    fn resolve_project_root<'a>(
        &'a self,
        project_id: Option<&'a str>,
    ) -> BoxFuture<'a, Result<String, ProjectRootError>>;

    /// The worktree `chat_id` works in; `None` when it works in the project itself.
    fn chat_worktree<'a>(
        &'a self,
        chat_id: &'a str,
    ) -> BoxFuture<'a, Result<Option<String>, ProjectRootError>>;
}
