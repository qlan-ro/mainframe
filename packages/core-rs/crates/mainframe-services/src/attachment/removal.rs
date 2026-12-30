//! Files uploaded for a message that then left the message box.

use std::io::ErrorKind;
use std::path::PathBuf;

use super::attachment_store::{AttachmentError, AttachmentStore, sanitize_file_name};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Removal {
    /// It is gone, or was not there.
    Gone,
    /// It went out with a message, which still shows it.
    Sent,
}

impl AttachmentStore {
    /// The path of the mark beside an attachment that went out. `None` for an id that is no path segment.
    fn sent_mark(&self, chat_id: &str, attachment_id: &str) -> Option<PathBuf> {
        let safe = mainframe_types::ids::is_safe_identifier(attachment_id);
        let dir = self.chat_dir(chat_id).ok().filter(|_| safe)?;
        Some(dir.join(format!("{attachment_id}.sent")))
    }

    /// Keeps these attachments for as long as the chat.
    pub async fn mark_sent(&self, chat_id: &str, attachment_ids: &[String]) {
        let _leaving = self.leaving.lock().await;
        for id in attachment_ids {
            let Some(mark) = self.sent_mark(chat_id, id) else {
                continue;
            };
            match tokio::fs::write(&mark, []).await {
                Err(error) if error.kind() != ErrorKind::NotFound => {
                    tracing::warn!(chat_id, %error, "could not mark an attachment as sent");
                }
                _ => {}
            }
        }
    }

    /// Removes an attachment no message took.
    pub async fn remove_unsent(
        &self,
        chat_id: &str,
        attachment_id: &str,
    ) -> Result<Removal, AttachmentError> {
        let _leaving = self.leaving.lock().await;
        let dir = self.chat_dir(chat_id)?;
        let (Some(mark), Some(stored)) = (
            self.sent_mark(chat_id, attachment_id),
            self.get(chat_id, attachment_id).await,
        ) else {
            return Ok(Removal::Gone);
        };
        if tokio::fs::try_exists(mark).await? {
            return Ok(Removal::Sent);
        }
        let file = format!("{attachment_id}-{}", sanitize_file_name(&stored.name));
        for path in [
            dir.join("files").join(file),
            dir.join(format!("{attachment_id}.json")),
        ] {
            match tokio::fs::remove_file(path).await {
                Err(error) if error.kind() != ErrorKind::NotFound => return Err(error.into()),
                _ => {}
            }
        }
        Ok(Removal::Gone)
    }
}
