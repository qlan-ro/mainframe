use super::FakeDeps;
use crate::external_session_service::ExternalSessionDeps;
use mainframe_adapter_api::{AdapterError, BoxFuture};
use mainframe_types::adapter::{ExternalSession, ExternalSessionPage};
use mainframe_types::paths::SessionFolders;
use mainframe_types::sync::LockExt as _;

impl ExternalSessionDeps for FakeDeps {
    fn external_session_adapter_ids(&self) -> Vec<String> {
        vec!["claude".into()]
    }
    fn list_external_sessions<'a>(
        &'a self,
        _: &'a str,
        folders: &'a SessionFolders,
        _: &'a [String],
        _: i64,
        _: i64,
    ) -> BoxFuture<'a, Result<ExternalSessionPage, AdapterError>> {
        let mut sessions = self.external_sessions.lock_recover().clone();
        sessions.retain(|session| session.cwd.is_none() || folders.hold(session.cwd.as_deref()));
        let total = sessions.len() as i64;
        Box::pin(async move {
            Ok(ExternalSessionPage {
                sessions,
                total,
                next_offset: None,
            })
        })
    }
}

pub(crate) fn external_session(id: &str, cwd: Option<String>) -> ExternalSession {
    ExternalSession {
        session_id: id.to_string(),
        adapter_id: "claude".to_string(),
        project_path: "/tmp/p".to_string(),
        cwd,
        first_prompt: None,
        title: None,
        name: None,
        message_count: None,
        created_at: "now".to_string(),
        modified_at: "now".to_string(),
        git_branch: None,
        model: None,
    }
}
