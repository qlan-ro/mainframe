//! The session behind a private fork's imported segment. It only reads the
//! stored snapshot back as history; it never spawns, sends or answers.

use std::sync::Arc;

use mainframe_adapter_api::{
    AdapterError, AdapterSession, BoxFuture, ContextFiles, ImageInput, SessionSink,
    StopBackgroundTaskResult,
};
use mainframe_types::adapter::{AdapterProcess, ControlResponse, SessionSpawnOptions};
use mainframe_types::chat::ChatMessage;
use mainframe_types::context::SkillFileEntry;
use mainframe_types::private_fork::{IMPORTED_HISTORY_ADAPTER_ID, imported_messages};
use mainframe_types::settings::ExecutionMode;

use crate::db::Db;

const REFUSED: AdapterError = AdapterError::Unsupported("run an imported conversation");

pub(super) struct ImportedHistorySession {
    pub(super) db: Db,
    pub(super) import_id: String,
    pub(super) chat_id: String,
    pub(super) project_path: String,
}

fn refused<'a, T: Send + 'a>() -> BoxFuture<'a, Result<T, AdapterError>> {
    Box::pin(async { Err(REFUSED) })
}

fn done<'a, T: Send + 'a>(value: T) -> BoxFuture<'a, Result<T, AdapterError>> {
    Box::pin(async move { Ok(value) })
}

impl AdapterSession for ImportedHistorySession {
    fn id(&self) -> &str {
        &self.import_id
    }
    fn adapter_id(&self) -> &str {
        IMPORTED_HISTORY_ADAPTER_ID
    }
    fn project_path(&self) -> &str {
        &self.project_path
    }
    fn is_spawned(&self) -> bool {
        false
    }
    fn spawn(
        &self,
        _options: Option<SessionSpawnOptions>,
        _sink: Option<Arc<dyn SessionSink>>,
    ) -> BoxFuture<'_, Result<AdapterProcess, AdapterError>> {
        refused()
    }
    fn kill(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        done(())
    }
    fn get_process_info(&self) -> Option<AdapterProcess> {
        None
    }
    fn send_message(
        &self,
        _message: String,
        _images: Vec<ImageInput>,
        _uuid: Option<String>,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        refused()
    }
    fn respond_to_permission(
        &self,
        _response: ControlResponse,
    ) -> BoxFuture<'_, Result<(), AdapterError>> {
        refused()
    }
    fn interrupt(&self) -> BoxFuture<'_, Result<(), AdapterError>> {
        done(())
    }
    fn set_model(&self, _model: String) -> BoxFuture<'_, Result<(), AdapterError>> {
        refused()
    }
    fn set_permission_mode(&self, _mode: ExecutionMode) -> BoxFuture<'_, Result<(), AdapterError>> {
        refused()
    }
    fn set_plan_mode(&self, _on: bool) -> BoxFuture<'_, Result<(), AdapterError>> {
        refused()
    }
    fn cancel_queued_message(&self, _uuid: String) -> BoxFuture<'_, Result<bool, AdapterError>> {
        done(false)
    }
    fn get_context_files(&self) -> ContextFiles {
        ContextFiles::default()
    }
    fn load_history(&self) -> BoxFuture<'_, Result<Vec<ChatMessage>, AdapterError>> {
        Box::pin(async move {
            let id = self.import_id.clone();
            let stored = self
                .db
                .call(move |db| db.chats.imported_history(&id))
                .await
                .map_err(|error| AdapterError::Message(error.to_string()))?
                .ok_or(AdapterError::Unavailable(
                    "The imported conversation is missing",
                ))?;
            Ok(imported_messages(
                &self.import_id,
                &self.chat_id,
                &stored.created_at,
                &stored.rows,
            ))
        })
    }
    fn extract_plan_files(&self) -> BoxFuture<'_, Result<Vec<String>, AdapterError>> {
        done(Vec::new())
    }
    fn extract_skill_files(&self) -> BoxFuture<'_, Result<Vec<SkillFileEntry>, AdapterError>> {
        done(Vec::new())
    }
    fn stop_background_task(
        &self,
        _task_id: String,
    ) -> BoxFuture<'_, Result<StopBackgroundTaskResult, AdapterError>> {
        refused()
    }
}
