//! `SessionFiles` over the workspace scopes and the chat's attachments.

use std::path::Path;
use std::sync::Arc;

use base64::{Engine as _, engine::general_purpose::STANDARD};
use mainframe_orchestration::errors::{ErrorCode, PortError, ToolError};
use mainframe_orchestration::ports::{BoxFuture, PictureRequest, SessionFiles};
use mainframe_runtime::fs::resolve_and_validate_path;
use mainframe_services::attachment::attachment_store::AttachmentKind;
use mainframe_services::attachment::{AttachmentStore, StoredAttachment};
use mainframe_services::workspace::worktree::is_directory_present_async;
use mainframe_types::chat::NO_PROJECT_ID;

use crate::bounded_read::{self, MIB, ReadError};
use crate::ctx::resolve_scope;
use crate::db::Db;
use crate::own_files::OwnFiles;
use crate::picture_type;

const MAX_PICTURE_BYTES: u64 = 5 * MIB;

pub struct StoredSessionFiles {
    db: Db,
    own_files: OwnFiles,
    attachments: Arc<AttachmentStore>,
}

fn refused(path: &str, why: &str) -> PortError {
    PortError::Public(ToolError::invalid(format!("{path}: {why}")))
}

impl StoredSessionFiles {
    pub fn new(db: Db, own_files: OwnFiles, attachments: Arc<AttachmentStore>) -> Self {
        Self {
            db,
            own_files,
            attachments,
        }
    }

    async fn folder_of(&self, project_id: &str, chat_id: &str) -> Result<String, PortError> {
        let folder = if project_id == NO_PROJECT_ID {
            self.own_folder(chat_id).await?
        } else {
            let scope = resolve_scope(&self.db, project_id, Some(chat_id)).await;
            scope
                .inspect_err(|error| {
                    tracing::warn!(chat_id, %error, "no folder to show a result from");
                })
                .ok()
                .map(|scope| scope.path)
        };
        folder.ok_or_else(|| {
            PortError::Public(ToolError::new(
                ErrorCode::WorkspaceInvalid,
                "That session's working folder is not there anymore.",
            ))
        })
    }

    /// The folder of a chat without a project, such as the personal assistant's.
    async fn own_folder(&self, chat_id: &str) -> Result<Option<String>, PortError> {
        let id = chat_id.to_owned();
        let chat = self.db.call(move |db| db.chats.get(&id)).await;
        let chat = chat.map_err(|error| PortError::Internal(error.to_string()))?;
        let folder = chat.and_then(|chat| chat.directory_override().map(str::to_owned));
        Ok(match folder {
            Some(path) if is_directory_present_async(&path).await => Some(path),
            _ => None,
        })
    }

    async fn picture(&self, folder: &str, path: &str) -> Result<StoredAttachment, PortError> {
        let Some(full) = resolve_and_validate_path(folder, path).await else {
            return Err(refused(
                path,
                "no such file in the session's working folder",
            ));
        };
        if self.own_files.check(&full).await.is_err() {
            return Err(refused(path, "this file can't be shown"));
        }
        let read = tokio::task::spawn_blocking(move || {
            let file = bounded_read::open_canonical(Path::new(&full))?;
            bounded_read::read_open(file, MAX_PICTURE_BYTES)
        });
        let bytes = match read.await {
            Ok(Ok(bytes)) => bytes,
            Ok(Err(ReadError::TooLarge)) => return Err(refused(path, "larger than 5 MB")),
            Ok(Err(error)) => return Err(refused(path, &error.to_string())),
            Err(error) => return Err(PortError::Internal(format!("read a picture: {error}"))),
        };
        let Some(kind) = picture_type::of(&bytes) else {
            return Err(refused(path, "not a PNG, JPEG, GIF or WebP picture"));
        };
        let name = Path::new(path).file_name().unwrap_or_default();
        Ok(StoredAttachment {
            name: name.to_string_lossy().into_owned(),
            media_type: format!("image/{kind}"),
            size_bytes: i64::try_from(bytes.len()).unwrap_or(i64::MAX),
            kind: AttachmentKind::Image,
            data: STANDARD.encode(bytes),
            original_path: None,
            materialized_path: None,
        })
    }
}

impl SessionFiles for StoredSessionFiles {
    fn folder(
        &self,
        project_id: String,
        chat_id: String,
    ) -> BoxFuture<'_, Result<String, PortError>> {
        Box::pin(async move { self.folder_of(&project_id, &chat_id).await })
    }

    fn keep_pictures(
        &self,
        request: PictureRequest,
    ) -> BoxFuture<'_, Result<Vec<String>, PortError>> {
        Box::pin(async move {
            let folder = self
                .folder_of(&request.source_project_id, &request.source_chat_id)
                .await?;
            let mut pictures = Vec::with_capacity(request.paths.len());
            for path in &request.paths {
                pictures.push(self.picture(&folder, path).await?);
            }
            let saved = self.attachments.save(&request.chat_id, pictures).await;
            let saved = saved.map_err(|error| PortError::Internal(error.to_string()))?;
            let ids: Vec<String> = saved.into_iter().map(|picture| picture.id).collect();
            // Otherwise a client may remove them, as files that left the message box.
            self.attachments.mark_sent(&request.chat_id, &ids).await;
            Ok(ids)
        })
    }
}

#[cfg(test)]
#[path = "session_files_tests.rs"]
mod tests;
