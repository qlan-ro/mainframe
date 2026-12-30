use super::*;

pub trait ProjectPaths: Send + Sync {
    fn projects_get_path(&self, project_id: &str) -> Option<String>;

    fn bind_project_path(&self, _chat_id: &str) -> Result<Option<String>, SeamError> {
        Ok(None)
    }

    /// Moves the project's private forks to "No project" and returns their ids.
    fn release_private_forks(&self, _project_id: &str) -> Result<Vec<String>, SeamError> {
        Ok(Vec::new())
    }

    fn chat_project_path(&self, chat: &Chat) -> Option<String> {
        chat.bound_project_path
            .clone()
            .or_else(|| self.projects_get_path(&chat.project_id))
    }

    fn projects_remove(&self, project_id: &str) -> Result<(), SeamError>;

    fn path_exists(&self, path: &str) -> bool;

    fn ensure_dir<'a>(&'a self, path: &'a str) -> BoxFuture<'a, ()>;

    /// Where a chat's linked files stay once its worktree is deleted.
    fn kept_files_dir(&self, chat_id: &str) -> std::path::PathBuf {
        std::env::temp_dir()
            .join("mainframe-kept-files")
            .join(chat_id)
    }

    fn fork_snapshots_dir(&self) -> String {
        std::env::temp_dir()
            .join("mainframe-fork-snapshots")
            .to_string_lossy()
            .into_owned()
    }

    fn history_cache_dir(&self) -> String {
        std::env::temp_dir()
            .join("mainframe-history-cache")
            .to_string_lossy()
            .into_owned()
    }
}
