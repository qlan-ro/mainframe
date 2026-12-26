use mainframe_types::BoxFuture;

#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct ProjectRootError(pub String);

pub trait ProjectRegistry: Send + Sync {
    /// The project's folder. An unknown project is an error, never another project's folder.
    fn resolve_project_root<'a>(
        &'a self,
        project_id: &'a str,
    ) -> BoxFuture<'a, Result<String, ProjectRootError>>;

    /// The worktree `chat_id` works in; `None` when it works in the project itself.
    fn chat_worktree<'a>(
        &'a self,
        chat_id: &'a str,
    ) -> BoxFuture<'a, Result<Option<String>, ProjectRootError>>;
}
