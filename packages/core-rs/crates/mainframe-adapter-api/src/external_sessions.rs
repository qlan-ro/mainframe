use crate::BoxFuture;
use mainframe_types::paths::SessionFolders;
use mainframe_types::{adapter::ExternalSessionPage, recent_folder::RecentFolder};

/// The most folders one provider reads from its history for one request.
pub const MAX_RECENT_FOLDERS: usize = 200;

pub trait ExternalSessions: Send + Sync {
    fn list(
        &self,
        folders: SessionFolders,
        exclude: Vec<String>,
        offset: i64,
        limit: i64,
    ) -> BoxFuture<'_, ExternalSessionPage>;

    /// Folders its newest sessions ran in, which may be gone or listed twice.
    /// Reads the start of at most a few dozen files.
    fn recent_folders(&self) -> BoxFuture<'_, Vec<RecentFolder>>;
}
