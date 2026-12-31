//! The files of a session an assistant shows a result from.

use crate::errors::{PortError, ToolError};
use mainframe_types::BoxFuture;

/// Pictures of `source_chat_id`'s work, to keep with `chat_id`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PictureRequest {
    pub chat_id: String,
    pub source_project_id: String,
    pub source_chat_id: String,
    pub paths: Vec<String>,
}

/// A refused path is [`PortError::Public`], so the model can correct it.
pub trait SessionFiles: Send + Sync {
    /// The folder a chat works in.
    fn folder(
        &self,
        project_id: String,
        chat_id: String,
    ) -> BoxFuture<'_, Result<String, PortError>>;

    /// Copies the pictures into the chat's attachments and returns their ids, in order.
    fn keep_pictures(
        &self,
        request: PictureRequest,
    ) -> BoxFuture<'_, Result<Vec<String>, PortError>>;
}

/// The service's default until the daemon attaches its own.
pub(crate) struct NoSessionFiles;

impl SessionFiles for NoSessionFiles {
    fn folder(&self, _: String, _: String) -> BoxFuture<'_, Result<String, PortError>> {
        Box::pin(async { Err(unavailable()) })
    }

    fn keep_pictures(&self, _: PictureRequest) -> BoxFuture<'_, Result<Vec<String>, PortError>> {
        Box::pin(async { Err(unavailable()) })
    }
}

fn unavailable() -> PortError {
    PortError::Public(ToolError::invalid("Session files are unavailable here."))
}
