//! What a session's new worktree gets before the first message goes out.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use mainframe_services::workspace::{
    copy_ignored, default_copies, folder_in_repository, keep_commands, kept_commands,
};
use mainframe_types::worktree_setup::WorktreeChoice;

use super::ChatManager;
use crate::config_manager::NewWorktree;
use crate::worktree_setup::{NewSetup, WorktreeSetups};

impl ChatManager {
    pub fn worktree_setups(&self) -> &WorktreeSetups {
        &self.worktree_setups
    }

    pub(super) fn report_setups(&self) {
        let manager = self.self_ref.clone();
        self.worktree_setups
            .report_to(Arc::new(move |chat_id, text| {
                if let Some(manager) = manager.get().and_then(std::sync::Weak::upgrade) {
                    manager.permission_handler.notice(chat_id, text);
                }
            }));
    }

    /// Copies the ignored files, then starts the commands. Neither keeps the
    /// session from its worktree: what went wrong is said in the session.
    pub(super) async fn set_up_worktree(
        &self,
        chat_id: &str,
        created: Option<NewWorktree>,
        choice: WorktreeChoice,
    ) {
        let Some(NewWorktree { project, path }) = created else {
            return;
        };
        let copies = match choice.copy {
            Some(files) => files,
            None => default_copies(&project).await.unwrap_or_else(|error| {
                tracing::warn!(chat_id, %error, "the ignored files could not be listed");
                Vec::new()
            }),
        };
        let folder = folder_in_repository(&project)
            .await
            .unwrap_or_else(|error| {
                tracing::warn!(chat_id, %error, "the project's place in its repository is unknown");
                PathBuf::new()
            });
        for failure in copy_ignored(&project, &path, &folder, &copies).await {
            let text = format!("Couldn’t copy {}. {}", failure.file, failure.reason);
            self.permission_handler.notice(chat_id, &text);
        }
        let settings = self.shared.deps.settings();
        let kept = kept_commands(settings, &project).await;
        // The first command someone lets run is kept, for worktrees nobody opens a form for.
        if let Some(chosen) = &choice.commands
            && kept.is_none()
            && !chosen.is_empty()
            && let Err(error) = keep_commands(settings, &project, chosen).await
        {
            tracing::warn!(chat_id, %error, "the commands for new worktrees were not kept");
        }
        let commands = choice.commands.or(kept).unwrap_or_default();
        self.worktree_setups.begin(NewSetup {
            chat_id: chat_id.to_owned(),
            folder: Path::new(&path).join(folder),
            commands,
            attended: choice.attended,
        });
    }
}
