use mainframe_adapter_api::BoxFuture;
use mainframe_types::paths::SessionFolders;

pub(crate) struct Provider(pub(crate) crate::external_session_cache::ExternalSessionCache);

impl mainframe_adapter_api::ExternalSessions for Provider {
    fn list(
        &self,
        folders: SessionFolders,
        exclude: Vec<String>,
        offset: i64,
        limit: i64,
    ) -> BoxFuture<'_, mainframe_types::adapter::ExternalSessionPage> {
        Box::pin(async move {
            crate::external_sessions::list_external_sessions(
                folders,
                &exclude,
                Some(crate::external_sessions::ExternalSessionListOpts {
                    offset: Some(offset),
                    limit: Some(limit),
                }),
                &self.0,
            )
            .await
        })
    }

    fn recent_folders(&self) -> BoxFuture<'_, Vec<mainframe_types::recent_folder::RecentFolder>> {
        Box::pin(async {
            crate::recent_folders::recent_folders(&crate::transcript::claude_projects_root()).await
        })
    }
}
