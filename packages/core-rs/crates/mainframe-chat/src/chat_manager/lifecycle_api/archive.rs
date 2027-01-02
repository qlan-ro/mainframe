use super::*;
use crate::chat_manager::KeepError;
use mainframe_runtime::sync::FlightClaim;
use mainframe_services::workspace::{AgreedLoss, LinkedFiles, WorktreeRemoval};
use mainframe_types::chat::ChatStatus;
use mainframe_types::git::{IdleArchiveRequest, SideChatSeen};
use mainframe_types::seam_error::SeamError;

/// What an archive that nobody confirmed may end.
pub(super) struct OnlyIf<'a> {
    pub(super) seen: &'a IdleArchiveRequest,
    /// Also over by [`ChatManager::finished_session`]'s rules, not just idle.
    pub(super) finished: bool,
}

/// The chat in the words of the request, or `None` when its side chat can't be read.
pub(super) fn as_seen(chat: &Chat) -> Option<IdleArchiveRequest> {
    let side_chat = match &chat.side_chat_id {
        Some(id) => Some(SideChatSeen {
            id: id.clone(),
            updated_at: chat.side_chat_updated_at.clone()?,
        }),
        None => None,
    };
    Some(IdleArchiveRequest {
        expected_updated_at: chat.updated_at.clone(),
        side_chat,
        keep_worktree: chat.worktree_path.clone(),
    })
}

impl ChatManager {
    /// Called while the archive holds both chats, so whatever this accepts is what the archive ends.
    fn check_idle_archive(
        &self,
        id: &str,
        only_if: &OnlyIf<'_>,
        side: Option<&str>,
    ) -> Result<(), ArchiveError> {
        // Before the queues are read: a send leaves its flight only once its prompt is stored.
        let in_flight = |id: &str| self.lifecycle.has_flight(id);
        if in_flight(id) || side.is_some_and(in_flight) {
            return Err(ArchiveError::Changed);
        }
        if only_if.finished {
            self.finished_session(id)?;
        }
        let read = |id: &str| self.try_get_chat(id).map_err(ArchiveError::Unchecked);
        let chat = read(id)?.ok_or(ArchiveError::Changed)?;
        if chat.temporary
            || chat.status == ChatStatus::Archived
            || chat.side_chat_id.as_deref() != side
            || as_seen(&chat).as_ref() != Some(only_if.seen)
        {
            return Err(ArchiveError::Changed);
        }
        if let Some(work) = self.unfinished(&chat).map_err(ArchiveError::Unchecked)? {
            return Err(ArchiveError::Busy(work));
        }
        let Some(side) = side else {
            return Ok(());
        };
        let side = read(side)?.ok_or(ArchiveError::Changed)?;
        match self.unfinished(&side).map_err(ArchiveError::Unchecked)? {
            Some(work) => Err(ArchiveError::SideChatBusy(work)),
            None => Ok(()),
        }
    }

    /// Unlike a move, an archive also drops what the chat asks the person to decide.
    pub(super) fn unfinished(&self, chat: &Chat) -> Result<Option<&'static str>, SeamError> {
        if let Some(work) = self.shared.open_work(chat)? {
            return Ok(Some(work));
        }
        let undecided = self.shared.deps.chats_awaiting_decision()?;
        Ok(undecided.contains(&chat.id).then_some("a decision for you"))
    }

    /// [`try_archive_chat`](Self::try_archive_chat) for callers with no one to
    /// tell: a refusal is logged.
    pub async fn archive_chat(
        &self,
        chat_id: &str,
        delete_worktree: bool,
    ) -> Option<WorktreeRemoval> {
        match self.try_archive_chat(chat_id, delete_worktree).await {
            Ok(removal) => removal,
            Err(error) => {
                tracing::warn!(chat_id, %error, "chat not archived");
                None
            }
        }
    }

    /// No session starts in the chat or its side chat until this returns. Both
    /// stop their tasks and sessions first: one that will not stop refuses the
    /// archive before anything is torn down. The side chat is then discarded
    /// before the worktree removal `delete_worktree` may trigger. No one was asked about its
    /// ignored files, so one that is nowhere else keeps the worktree.
    pub async fn try_archive_chat(
        &self,
        chat_id: &str,
        delete_worktree: bool,
    ) -> Result<Option<WorktreeRemoval>, ArchiveError> {
        let named = delete_worktree.then_some(&[][..]);
        self.archive_checked(chat_id, named, None)
            .await
            .map(|(removal, _)| removal)
    }

    /// Archives the chat and deletes its worktree, unless it has ignored files of its own that aren't
    /// in `named`: those the person was told of.
    pub async fn archive_chat_and_worktree(
        &self,
        chat_id: &str,
        named: &[String],
    ) -> Result<Option<WorktreeRemoval>, ArchiveError> {
        self.archive_checked(chat_id, Some(named), None)
            .await
            .map(|(removal, _)| removal)
    }

    async fn hold_for_archive(
        &self,
        id: &str,
        side: Option<&str>,
        only_if: Option<&OnlyIf<'_>>,
    ) -> Result<Vec<FlightClaim>, ArchiveError> {
        let ids = side.into_iter().chain([id]).collect::<Vec<_>>();
        let closing = self.lifecycle.claim_closing(&ids).await;
        if let Some(only_if) = only_if {
            self.check_idle_archive(id, only_if, side)?;
        }
        Ok(closing)
    }

    pub(super) async fn archive_checked(
        &self,
        chat_id: &str,
        delete_worktree: Option<&[String]>,
        only_if: Option<OnlyIf<'_>>,
    ) -> Result<(Option<WorktreeRemoval>, Vec<FlightClaim>), ArchiveError> {
        let refused = || match only_if {
            Some(_) => Err(ArchiveError::Changed),
            None => Ok((None, Vec::new())),
        };
        let side_chat_id =
            storage_event!(self.shared, Some(chat_id); self.shared.deps.chats_get(chat_id), refused())
                .and_then(|chat| chat.side_chat_id);
        let closing = self
            .hold_for_archive(chat_id, side_chat_id.as_deref(), only_if.as_ref())
            .await?;
        self.stop_archive_side_chat(side_chat_id.as_deref()).await?;
        let stopped = self.lifecycle.stop_for_archive(chat_id).await?;
        let written = storage_event!(
            self.shared, Some(chat_id); self.close_maintenance_queue(chat_id).await, refused()
        );
        let worktree =
            delete_worktree.and_then(|named| Some((self.chat_worktree(chat_id)?, named)));
        // Asked before its sub-agents are stopped: one that worked until now left its work half done.
        let in_use = self
            .helper_works_in(worktree.as_ref().map(|(path, _)| path.as_str()))
            .await;
        // Its transcript can't be found any more once it is discarded.
        let side_links = match (&worktree, &side_chat_id) {
            (Some((path, _)), Some(side)) if !in_use => self.links_of(path, side).await,
            _ => Ok(LinkedFiles::default()),
        };
        self.end_what_it_started(chat_id, side_chat_id).await;
        let goes = worktree.is_some() && !in_use;
        let shared = self
            .lifecycle
            .release_for_archive(chat_id, goes, &stopped)
            .await;
        let (goes, kept) = self
            .goes_or_kept(chat_id, worktree, in_use || shared, side_links)
            .await;
        let removal = self
            .lifecycle
            .finish_archive_chat(chat_id, goes, stopped)
            .await
            .or(kept);
        self.settle_closed_queue(chat_id, written).await;
        self.forget_archived(chat_id);
        Ok((removal, closing))
    }

    async fn end_what_it_started(&self, chat_id: &str, side_chat_id: Option<String>) {
        self.end_agent_calls(chat_id).await;
        if let Some(side_chat_id) = side_chat_id
            && let Err(err) = self.discard_chat(&side_chat_id).await
        {
            tracing::warn!(chat_id, side_chat_id, error = %err, "failed to discard side chat before archiving its parent");
        }
        self.archive_finished_helpers(chat_id).await;
    }

    fn forget_archived(&self, chat_id: &str) {
        self.teardown.clear(chat_id, TeardownMode::Archive);
        self.shared.deps.tracker_remove_chat(chat_id);
        self.event_handler
            .notify_chat_surface(crate::chat_surface::ChatSurfaceEvent::ChatEnded {
                chat_id: chat_id.to_string(),
            });
    }

    /// A finished sub-agent's session shows in no list, so it goes with the one that asked for it.
    async fn archive_finished_helpers(&self, chat_id: &str) {
        let helpers = match self.shared.finished_helpers(chat_id) {
            Ok(helpers) => helpers,
            Err(error) => {
                tracing::warn!(chat_id, %error, "could not list the finished sub-agents to archive");
                return;
            }
        };
        for helper in helpers {
            if let Err(error) = Box::pin(self.archive_checked(&helper, None, None)).await {
                tracing::warn!(chat_id = %helper, %error, "finished sub-agent not archived");
            }
        }
    }

    fn chat_worktree(&self, chat_id: &str) -> Option<String> {
        self.get_chat(chat_id)?.worktree_path
    }

    /// A worktree whose sessions can't be listed counts as in use.
    async fn helper_works_in(&self, worktree: Option<&str>) -> bool {
        let Some(worktree) = worktree else {
            return false;
        };
        match self.shared.worktree_users(worktree).await {
            Ok(users) => users
                .iter()
                .any(|user| user.helper && !user.finished_helper),
            Err(_) => true,
        }
    }

    /// What may go with the worktree, or else why it stays. Neither when nobody asked for its removal.
    async fn goes_or_kept(
        &self,
        chat_id: &str,
        worktree: Option<(String, &[String])>,
        in_use: bool,
        side_links: Result<LinkedFiles, KeepError>,
    ) -> (Option<AgreedLoss>, Option<WorktreeRemoval>) {
        let Some((worktree, named)) = worktree else {
            return (None, None);
        };
        if in_use {
            return (None, Some(WorktreeRemoval::InUse));
        }
        let mut agreed = AgreedLoss {
            named: named.to_vec(),
            ..Default::default()
        };
        if tokio::fs::metadata(&worktree).await.is_ok() {
            let linked = match side_links {
                Ok(links) => self.keep_links_for_archive(&worktree, chat_id, links).await,
                Err(error) => Err(error),
            };
            match linked {
                Ok(linked) => agreed.linked = linked,
                Err(error) => {
                    tracing::warn!(chat_id, %error, "keeping the worktree for its linked files");
                    return (None, Some(WorktreeRemoval::LinkedFiles));
                }
            }
        }
        (Some(agreed), None)
    }

    async fn stop_archive_side_chat(&self, side: Option<&str>) -> Result<(), ArchiveError> {
        if let Some(side_chat_id) = side {
            self.lifecycle
                .stop_with_tasks(side_chat_id)
                .await
                .map_err(|source| ArchiveError::SessionWouldNotStop {
                    chat_id: side_chat_id.to_owned(),
                    source,
                })?;
        }
        Ok(())
    }
}

#[cfg(test)]
#[path = "idle_archive_tests.rs"]
mod tests;
