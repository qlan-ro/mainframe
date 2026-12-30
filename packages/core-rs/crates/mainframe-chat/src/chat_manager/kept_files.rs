//! The files a chat links to that only its worktree has, kept with the chat when the worktree goes.
use super::*;
use crate::transcript_presence::reconcile_transcript_presence;
use mainframe_adapter_api::AdapterError;
use mainframe_services::workspace::{
    LinkedFile, files_linked_from_outside, keep_files, linked_files, note_worktree, passed_on_from,
};
use mainframe_types::chat::MessageContent;
use mainframe_types::content::LeafContent;
use std::path::Path;

#[derive(Debug, thiserror::Error)]
pub enum KeepError {
    #[error(transparent)]
    Store(#[from] mainframe_types::seam_error::SeamError),
    #[error("the chat “{0}” couldn’t be read, so the files it links to aren’t known")]
    Unreadable(String),
    #[error("a file the chat “{chat}” links to couldn’t be kept: {source}")]
    Copy {
        chat: String,
        source: std::io::Error,
    },
}

struct Linked {
    chat: Chat,
    files: Vec<LinkedFile>,
    /// The chat works in the worktree. Otherwise it passes on a link from one that does.
    own: bool,
}

impl ChatManager {
    /// What the sessions of this worktree, and those that asked for them, link to there and git
    /// doesn't keep, by path.
    pub async fn linked_files_in(&self, worktree: &str) -> Result<Vec<LinkedFile>, KeepError> {
        let linked = self.linked_by_chat(worktree).await?;
        let mut all: Vec<_> = linked.into_iter().flat_map(|linked| linked.files).collect();
        all.sort();
        all.dedup();
        Ok(all)
    }

    /// Copies those files to the chats that link to them. Nothing in the worktree changes.
    pub async fn keep_linked_files_of(&self, worktree: &str) -> Result<(), KeepError> {
        for Linked { chat, files, own } in self.linked_by_chat(worktree).await? {
            let kept = self.shared.deps.kept_files_dir(&chat.id);
            let failed = |source| KeepError::Copy {
                chat: name(&chat),
                source,
            };
            if own {
                keep_files(worktree, &files, &kept).await.map_err(failed)?;
                let linked_to = chat.worktree_path.as_deref().unwrap_or(worktree);
                note_worktree(&kept, linked_to).await.map_err(failed)?;
            } else {
                let kept = passed_on_from(&kept, Path::new(worktree));
                keep_files(worktree, &files, &kept).await.map_err(failed)?;
            }
        }
        Ok(())
    }

    async fn linked_by_chat(&self, worktree: &str) -> Result<Vec<Linked>, KeepError> {
        let own = self.shared.chats_of_worktree(worktree).await?;
        let askers = self.shared.askers_of(&own)?;
        let own = own.into_iter().map(|chat| (chat, true));
        let mut found = Vec::new();
        for (mut chat, own) in own.chain(askers.into_iter().map(|chat| (chat, false))) {
            let texts = match self.conversation_texts(&chat.id).await {
                Ok(texts) => texts,
                // A transcript the provider deleted shows no links any more.
                Err(_) if reconcile_transcript_presence(&self.shared, &mut chat).await => continue,
                Err(error) => {
                    tracing::warn!(chat_id = %chat.id, %error, "could not read the chat before its worktree goes");
                    return Err(KeepError::Unreadable(name(&chat)));
                }
            };
            let files = match own {
                true => linked_files(worktree, &texts).await,
                false => files_linked_from_outside(worktree, &texts).await,
            };
            let files = files.map_err(|source| KeepError::Copy {
                chat: name(&chat),
                source,
            })?;
            if !files.is_empty() {
                found.push(Linked { chat, files, own });
            }
        }
        Ok(found)
    }

    async fn conversation_texts(&self, chat_id: &str) -> Result<Vec<String>, AdapterError> {
        let (messages, _) =
            mainframe_adapter_api::transcript_lookup::scope_if_needed(self.search_history(chat_id))
                .await?;
        let texts = messages.iter().flat_map(|message| &message.content);
        Ok(texts
            .filter_map(|content| match content {
                MessageContent::Leaf(LeafContent::Text { text, .. }) => Some(text.clone()),
                _ => None,
            })
            .collect())
    }
}

fn name(chat: &Chat) -> String {
    chat.title.clone().unwrap_or_else(|| "Untitled".to_owned())
}
