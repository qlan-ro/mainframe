use super::*;

impl ChatConfigManager {
    pub(super) async fn worktree_dir(&self) -> String {
        read_setting(self.shared.deps.settings(), "general", "worktreeDir")
            .await
            .unwrap_or_else(|| GeneralConfig::default().worktree_dir)
    }

    pub async fn enable_worktree(
        &self,
        chat_id: &str,
        base_branch: &str,
        branch_name: &str,
    ) -> Result<Option<NewWorktree>, ConfigError> {
        self.enable_worktree_from(
            chat_id,
            branch_name,
            WorktreeSource::NewBranch { base_branch },
        )
        .await
    }

    /// `enable_worktree` for a caller that reuses one branch across runs (an
    /// automation's fixed worktree branch): bind to the worktree that already
    /// has the branch checked out, else check the existing branch out into a
    /// new worktree, else create the branch from `base_branch`.
    pub async fn enable_or_reuse_worktree(
        &self,
        chat_id: &str,
        base_branch: &str,
        branch_name: &str,
    ) -> Result<Option<NewWorktree>, ConfigError> {
        let chat = self
            .require_active_chat(chat_id)?
            .lock_recover()
            .chat
            .clone();
        let project = self
            .shared
            .deps
            .chat_project_path(&chat)
            .ok_or_else(|| NotFound::unnamed("Project"))?;
        if let Some(worktree_path) = find_branch_worktree(&project, branch_name).await {
            self.attach_worktree(chat_id, &worktree_path, Some(branch_name))
                .await?;
            return Ok(None);
        }
        let source = if branch_exists(&project, branch_name).await {
            WorktreeSource::ExistingBranch
        } else {
            WorktreeSource::NewBranch { base_branch }
        };
        self.enable_worktree_from(chat_id, branch_name, source)
            .await
    }

    async fn enable_worktree_from(
        &self,
        chat_id: &str,
        branch_name: &str,
        source: WorktreeSource<'_>,
    ) -> Result<Option<NewWorktree>, ConfigError> {
        let cell = self.require_active_chat(chat_id)?;
        let chat = cell.lock_recover().chat.clone();
        if chat.worktree_path.is_some() {
            return Ok(None);
        }
        let project = self
            .shared
            .deps
            .chat_project_path(&chat)
            .ok_or_else(|| NotFound::unnamed("Project"))?;

        let project_id = chat.project_id;
        let adapter = chat.adapter_id;
        if let Some(session_id) = chat.vendor_session_id {
            // Mid-session path. The worktree is created while the chat still runs,
            // so a failed `git worktree add` leaves it untouched.
            let info = self
                .create_chat_worktree(&project, branch_name, source)
                .await?;
            let created = NewWorktree::of(&project, &info.0);
            self.enable_live_worktree(
                &cell,
                chat_id,
                &project_id,
                &project,
                ActiveSession {
                    adapter_id: &adapter,
                    session_id: Some(&session_id),
                },
                info,
            )
            .await?;
            return Ok(Some(created));
        }

        // Pre-session path: kill any untracked process and create worktree
        self.detach_session(&cell).await?;

        let (info, base_branch) = self
            .create_chat_worktree(&project, branch_name, source)
            .await?;
        self.relocate_new_worktree(chat_id, &adapter, &project, &info.worktree_path)
            .await?;
        let created = NewWorktree::of(&project, &info);
        self.apply_worktree_update(
            &cell,
            chat_id,
            Some(info.worktree_path),
            Some(info.branch_name),
            base_branch,
            None,
        )?;
        self.move_side_chat(chat_id).await;
        Ok(Some(created))
    }
    async fn enable_live_worktree(
        &self,
        cell: &Arc<Mutex<ActiveChat>>,
        chat_id: &str,
        project_id: &str,
        project: &str,
        active: ActiveSession<'_>,
        info: (
            mainframe_services::workspace::worktree::WorktreeInfo,
            Option<String>,
        ),
    ) -> Result<(), ConfigError> {
        let (info, base_branch) = info;
        self.rebind_live_session(
            cell,
            chat_id,
            LiveRebind {
                project_id,
                old_dir: project,
                old_worktree: None,
                active,
                worktree_path: info.worktree_path.clone(),
                branch_name: Some(info.branch_name),
                base_branch,
            },
        )
        .await
        .map_err(|err| match err {
            ConfigError::TranscriptMoveFailed(source) => ConfigError::WorktreeCreated {
                worktree_path: info.worktree_path,
                source,
            },
            ConfigError::Store(source) => ConfigError::WorktreeCreated {
                worktree_path: info.worktree_path,
                source: RelocateError::Store(source),
            },
            other => other,
        })
    }

    async fn relocate_new_worktree(
        &self,
        chat_id: &str,
        adapter: &str,
        project: &str,
        worktree_path: &str,
    ) -> Result<(), ConfigError> {
        // A switched chat whose new segment hasn't sent yet still owns its
        // earlier sessions; returning to one resumes it from the worktree.
        let active = ActiveSession {
            adapter_id: adapter,
            session_id: None,
        };
        relocate_transcripts(
            self.shared.deps.as_ref(),
            chat_id,
            active,
            project,
            worktree_path,
        )
        .await
        .map_err(|err| {
            tracing::error!(
                chat_id,
                worktree_path,
                error = %err,
                "failed to move session files into the new worktree"
            );
            ConfigError::WorktreeCreated {
                worktree_path: worktree_path.to_string(),
                source: err,
            }
        })?;
        Ok(())
    }
    async fn create_chat_worktree(
        &self,
        project: &str,
        branch_name: &str,
        source: WorktreeSource<'_>,
    ) -> Result<
        (
            mainframe_services::workspace::worktree::WorktreeInfo,
            Option<String>,
        ),
        WorktreeError,
    > {
        let dir_name = self.worktree_dir().await;
        match source {
            WorktreeSource::NewBranch { base_branch } => {
                let recorded =
                    mainframe_services::workspace::is_branch_start_point(project, base_branch)
                        .await
                        .then(|| base_branch.to_string());
                let worktree =
                    create_worktree(project, &dir_name, base_branch, branch_name).await?;
                Ok((worktree, recorded))
            }
            WorktreeSource::ExistingBranch => {
                let worktree = checkout_worktree(project, &dir_name, branch_name).await?;
                Ok((worktree, None))
            }
        }
    }
}

/// A worktree that was just made, and the checkout it was made from.
#[derive(Debug)]
pub struct NewWorktree {
    pub project: String,
    pub path: String,
}

impl NewWorktree {
    fn of(project: &str, info: &mainframe_services::workspace::WorktreeInfo) -> Self {
        Self {
            project: project.to_owned(),
            path: info.worktree_path.clone(),
        }
    }
}

/// Where a newly created worktree's branch comes from.
#[derive(Clone, Copy)]
enum WorktreeSource<'a> {
    /// Create the branch from `base_branch` (`git worktree add -b`).
    NewBranch { base_branch: &'a str },
    /// Check out a branch that already exists.
    ExistingBranch,
}
