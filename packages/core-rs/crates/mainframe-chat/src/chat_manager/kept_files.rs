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
    #[error("the session “{0}” couldn’t be read, so the files it links to aren’t known")]
    Unreadable(String),
    #[error("a file the session “{chat}” links to couldn’t be kept: {source}")]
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

    /// What one chat that works in the worktree links to there and git doesn't keep.
    pub(super) async fn links_of(
        &self,
        worktree: &str,
        chat_id: &str,
    ) -> Result<LinkedFiles, KeepError> {
        let Some(chat) = self.shared.deps.chats_get(chat_id)? else {
            return Ok(LinkedFiles::default());
        };
        let paths = WorktreePaths::of(worktree, chat.worktree_path.clone())
            .await
            .map_err(KeepError::Worktree)?;
        let linked = self.linked_by(&paths, chat, true).await?;
        Ok(linked.map(|linked| linked.files).unwrap_or_default())
    }

    /// As [`Self::keep_linked_files_of`], and `chat_id` takes over what its discarded side chat
    /// linked to.
    pub(super) async fn keep_links_for_archive(
        &self,
        worktree: &str,
        chat_id: &str,
        side_chat: LinkedFiles,
    ) -> Result<LinkedFiles, KeepError> {
        let mut all = self.keep_linked_files_of(worktree).await?;
        if !side_chat.kept.is_empty() {
            let chat = self.get_chat(chat_id);
            let known = chat.as_ref().and_then(|chat| chat.worktree_path.clone());
            let paths = WorktreePaths::of(worktree, known)
                .await
                .map_err(KeepError::Worktree)?;
            let kept = self.shared.deps.kept_files_dir(chat_id);
            keep_files(&paths, true, &side_chat.kept, &kept)
                .await
                .map_err(|source| KeepError::Copy {
                    chat: chat.as_ref().map_or_else(|| chat_id.to_owned(), name),
                    source,
                })?;
        }
        all.add(side_chat);
        Ok(all)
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
        for (chat, own) in own.chain(askers.into_iter().map(|chat| (chat, false))) {
            found.extend(self.linked_by(&paths, chat, own).await?);
        }
        Ok((paths, found))
    }

    /// `None` when the provider deleted the transcript: it shows no links any more.
    async fn linked_by(
        &self,
        paths: &WorktreePaths,
        mut chat: Chat,
        own: bool,
    ) -> Result<Option<Linked>, KeepError> {
        let texts = match self.conversation_texts(&chat.id).await {
            Ok(texts) => texts,
            Err(_) if reconcile_transcript_presence(&self.shared, &mut chat).await => {
                return Ok(None);
            }
            Err(error) => {
                tracing::warn!(chat_id = %chat.id, %error, "could not read the chat before its worktree goes");
                return Err(KeepError::Unreadable(name(&chat)));
            }
        };
        let files = match own {
            true => linked_files(paths, &texts).await,
            false => files_linked_from_outside(paths, &texts).await,
        };
        let files = files.map_err(|source| KeepError::Copy {
            chat: name(&chat),
            source,
        })?;
        Ok(Some(Linked { chat, files, own }))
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
