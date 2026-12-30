//! The files a chat links to that only its worktree has, kept with the chat when the worktree goes.
use super::*;
use crate::transcript_presence::reconcile_transcript_presence;
use mainframe_services::workspace::{
    LinkedFiles, WorktreePaths, files_linked_from_outside, keep_files, linked_files,
};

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
    #[error("the worktree’s folder couldn’t be read: {0}")]
    Worktree(std::io::Error),
}

struct Linked {
    chat: Chat,
    files: LinkedFiles,
    /// The chat works in the worktree. Otherwise it passes on a link from one that does.
    own: bool,
}

impl ChatManager {
    /// What the sessions of this worktree, and those that asked for them, link to there and git
    /// doesn't keep, by path.
    pub async fn linked_files_in(&self, worktree: &str) -> Result<LinkedFiles, KeepError> {
        let (_, linked) = self.linked_by_chat(worktree).await?;
        Ok(together(linked))
    }

    /// Copies those files to the chats that link to them, and says which ones got no copy.
    /// Nothing in the worktree changes.
    pub async fn keep_linked_files_of(&self, worktree: &str) -> Result<LinkedFiles, KeepError> {
        let (paths, linked) = self.linked_by_chat(worktree).await?;
        for Linked { chat, files, own } in linked.iter().filter(|link| !link.files.kept.is_empty())
        {
            let kept = self.shared.deps.kept_files_dir(&chat.id);
            keep_files(&paths, *own, &files.kept, &kept)
                .await
                .map_err(|source| KeepError::Copy {
                    chat: name(chat),
                    source,
                })?;
        }
        Ok(together(linked))
    }

    async fn linked_by_chat(
        &self,
        worktree: &str,
    ) -> Result<(WorktreePaths, Vec<Linked>), KeepError> {
        let own = self.shared.chats_of_worktree(worktree).await?;
        let askers = self.shared.askers_of(&own)?;
        let known = own.iter().filter_map(|chat| chat.worktree_path.clone());
        let paths = WorktreePaths::of(worktree, known)
            .await
            .map_err(KeepError::Worktree)?;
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
                true => linked_files(&paths, &texts).await,
                false => files_linked_from_outside(&paths, &texts).await,
            };
            let files = files.map_err(|source| KeepError::Copy {
                chat: name(&chat),
                source,
            })?;
            found.push(Linked { chat, files, own });
        }
        Ok((paths, found))
    }
}

fn together(linked: Vec<Linked>) -> LinkedFiles {
    let mut all = LinkedFiles::default();
    for Linked { files, .. } in linked {
        all.add(files);
    }
    all
}

fn name(chat: &Chat) -> String {
    chat.title.clone().unwrap_or_else(|| "Untitled".to_owned())
}
