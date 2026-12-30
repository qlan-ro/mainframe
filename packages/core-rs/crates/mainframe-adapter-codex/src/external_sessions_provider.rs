use mainframe_adapter_api::BoxFuture;
use mainframe_types::adapter::ExternalSessionPage;
use mainframe_types::paths::SessionFolders;
use mainframe_types::recent_folder::RecentFolder;

pub(crate) struct Provider;

impl mainframe_adapter_api::ExternalSessions for Provider {
    fn list(
        &self,
        folders: SessionFolders,
        exclude: Vec<String>,
        offset: i64,
        limit: i64,
    ) -> BoxFuture<'_, ExternalSessionPage> {
        Box::pin(async move {
            crate::external_sessions::list_external_sessions(
                &folders,
                &exclude,
                Some(offset.max(0) as usize),
                Some(limit.max(0) as usize),
                None,
            )
            .await
        })
    }

    fn recent_folders(&self) -> BoxFuture<'_, Vec<RecentFolder>> {
        let root = crate::external_sessions::codex_sessions_root();
        Box::pin(async move { crate::recent_folders::recent_folders(&root).await })
    }
}
