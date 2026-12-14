use super::*;

impl ExternalSessionDeps for DaemonChatDeps {
    fn create_imported_chat(&self, project_id: &str, adapter_id: &str) -> Result<Chat, SeamError> {
        let new_chat = NewChat {
            project_id: project_id.into(),
            adapter_id: adapter_id.into(),
            scratch_root: Some(self.data_dir.join("scratch").to_string_lossy().into_owned()),
            ..Default::default()
        };
        self.db
            .call_blocking(move |db| db.chats.create_imported(&new_chat))
            .map_err(SeamError::new)
    }

    fn external_session_adapter_ids(&self) -> Vec<String> {
        self.adapters
            .get_all()
            .into_iter()
            .filter(|adapter| adapter.external_sessions().is_some())
            .map(|adapter| adapter.id().to_string())
            .collect()
    }
    fn list_external_sessions<'a>(
        &'a self,
        adapter_id: &'a str,
        project_path: &'a str,
        exclude_ids: &'a [String],
        offset: i64,
        limit: i64,
    ) -> BoxFuture<'a, Result<ExternalSessionPage, AdapterError>> {
        Box::pin(async move {
            let Some(adapter) = self
                .adapters
                .get(adapter_id)
                .and_then(|adapter| adapter.external_sessions())
            else {
                tracing::warn!(adapter_id, "unknown adapter id");
                return Ok(ExternalSessionPage {
                    sessions: Vec::new(),
                    total: 0,
                    next_offset: None,
                });
            };
            Ok(adapter
                .list(
                    project_path.to_string(),
                    exclude_ids.to_vec(),
                    offset,
                    limit,
                )
                .await)
        })
    }
}
