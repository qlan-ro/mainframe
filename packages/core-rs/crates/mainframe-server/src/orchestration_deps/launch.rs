//! `chat_launch` / `delegate_task` chat creation over `ChatManager`: validate
//! the workspace first, create the chat, provision its worktree, then apply
//! plan mode, title, and agent provenance.

use mainframe_orchestration::errors::{ErrorCode, PortError, ToolError};
use mainframe_orchestration::ports::{
    ChatFolders, ChatView, LaunchDefaults, LaunchRequest, LaunchWorkspace,
};
use mainframe_services::settings::get_provider_config;
use mainframe_types::chat::{NO_PROJECT_ID, NewChat, SessionTuning};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::model_choice::CliDefaults;
use mainframe_types::settings::BoolString;

use super::chat_port::DaemonOrchestrationPort;
use super::workspace::{check_new_worktree, invalid};
use crate::cli_defaults::{self, Place};
use crate::worktree_membership::check_existing_worktree;

/// Where the new chat's row points before any worktree is provisioned.
#[derive(Default)]
struct Placement {
    worktree_path: Option<String>,
    branch_name: Option<String>,
    /// The directory a non-project chat shares; `None` gives it its own.
    scratch_path: Option<String>,
    /// `None` takes the project's first folder.
    folders: Option<ChatFolders>,
    /// `(base, branch)` to provision after the row exists.
    new_worktree: Option<(String, String)>,
}

impl Placement {
    fn directory(&self) -> Option<&str> {
        self.worktree_path
            .as_deref()
            .or(self.scratch_path.as_deref())
            .or(self.folders.as_ref().map(|f| f.primary.as_str()))
    }

    /// The new chat's bound folder and its additional ones.
    fn chat_folders(&self) -> (Option<String>, Vec<String>) {
        match &self.folders {
            Some(folders) => (Some(folders.primary.clone()), folders.inputs.clone()),
            None => (None, Vec::new()),
        }
    }
}

impl DaemonOrchestrationPort {
    pub(super) async fn launch(&self, request: LaunchRequest) -> Result<ChatView, PortError> {
        let placement = self.place(&request.project_id, &request.workspace).await?;
        let automation_run_id = match request.parent_chat_id.as_deref() {
            Some(parent_id) => self
                .chats
                .try_get_chat(parent_id)
                .map_err(|error| PortError::Internal(error.to_string()))?
                .and_then(|parent| parent.automation_run_id),
            None => None,
        };
        let (bound_project_path, input_folders) = placement.chat_folders();
        let chat = self
            .chats
            .create_chat_with_defaults(
                NewChat {
                    project_id: request.project_id.clone(),
                    adapter_id: request.adapter_id.clone(),
                    model: request.model.clone(),
                    permission_mode: Some(request.permission_mode.as_str().to_string()),
                    automation_run_id,
                    temporary: false,
                    scratch_root: None,
                    scratch_path: placement.scratch_path.clone(),
                    bound_project_path,
                    input_folders,
                    worktree_path: None,
                    branch_name: None,
                    task_key: None,
                    request_id: None,
                },
                placement.worktree_path.as_deref(),
                placement.branch_name.as_deref(),
            )
            .await
            .map_err(|error| PortError::Internal(error.to_string()))?;
        if let Some((base, branch)) = &placement.new_worktree
            && let Err(err) = self.chats.enable_worktree(&chat.id, base, branch).await
        {
            // The chat would otherwise run in the project root, which the
            // caller did not ask for; retire it instead of leaving a stray.
            tracing::warn!(chat_id = chat.id, error = %err, "worktree provisioning failed; archiving the new chat");
            self.chats.archive_chat(&chat.id, false).await;
            return Err(invalid(format!("Could not create the worktree: {err}")));
        }
        self.finish(&chat.id, &request).await
    }

    /// Resolves and validates where the chat runs, before anything exists.
    async fn place(
        &self,
        project_id: &str,
        workspace: &LaunchWorkspace,
    ) -> Result<Placement, PortError> {
        if project_id == NO_PROJECT_ID {
            return match workspace {
                LaunchWorkspace::ProjectRoot => Ok(Placement::default()),
                LaunchWorkspace::SharedScratch { scratch_path } => Ok(Placement {
                    scratch_path: Some(scratch_path.clone()),
                    ..Default::default()
                }),
                _ => Err(invalid("A non-project chat has no worktree to use")),
            };
        }
        let project_path = self.project_path(project_id).await?;
        match workspace {
            LaunchWorkspace::ProjectRoot => Ok(Placement::default()),
            LaunchWorkspace::Shared {
                worktree_path,
                branch_name,
                folders,
            } => Ok(Placement {
                worktree_path: worktree_path.clone(),
                branch_name: branch_name.clone(),
                folders: folders.clone(),
                ..Default::default()
            }),
            LaunchWorkspace::SharedScratch { .. } => {
                Err(invalid("A project chat has no scratch directory"))
            }
            LaunchWorkspace::NewWorktree {
                base_branch,
                branch_name,
                folders,
            } => {
                let repository = folders.as_ref().map_or(&project_path, |f| &f.primary);
                check_new_worktree(repository, base_branch, branch_name).await?;
                Ok(Placement {
                    folders: folders.clone(),
                    new_worktree: Some((base_branch.clone(), branch_name.clone())),
                    ..Default::default()
                })
            }
            LaunchWorkspace::ExistingWorktree {
                worktree_path,
                folders,
            } => existing_worktree(&project_path, worktree_path, folders.as_ref()).await,
        }
    }

    async fn project_path(&self, project_id: &str) -> Result<String, PortError> {
        let id = project_id.to_string();
        let project = self
            .db
            .call(move |d| d.projects.get(&id))
            .await
            .map_err(|err| PortError::Internal(format!("read project: {err}")))?;
        project.map(|p| p.path).ok_or_else(|| {
            PortError::Public(ToolError::new(
                ErrorCode::ProjectNotFound,
                format!("No project {project_id}."),
            ))
        })
    }

    pub(super) async fn provider_defaults(&self, adapter_id: &str) -> LaunchDefaults {
        let settings = get_provider_config(&self.db, adapter_id).await;
        LaunchDefaults {
            model: settings.default_model,
            effort: settings.default_effort,
            ultracode: settings.default_ultracode == Some(BoolString::True),
        }
    }

    pub(super) async fn configured_defaults(
        &self,
        adapter_id: &str,
        project_id: &str,
        workspace: &LaunchWorkspace,
    ) -> Result<Option<CliDefaults>, PortError> {
        let placement = self.place(project_id, workspace).await?;
        let place = Place {
            project_id: Some(project_id),
            directory: placement.directory(),
        };
        Ok(cli_defaults::read(&self.db, &self.adapters, adapter_id, place).await)
    }

    pub(super) async fn model_in(
        &self,
        adapter_id: &str,
        project_id: &str,
        workspace: &LaunchWorkspace,
    ) -> Result<Option<String>, PortError> {
        let placement = self.place(project_id, workspace).await?;
        let place = Place {
            project_id: Some(project_id),
            directory: placement.directory(),
        };
        Ok(cli_defaults::read_model(&self.db, &self.adapters, adapter_id, place).await)
    }

    /// Effort, plan mode, title, and provenance, then the chat as it now stands.
    async fn finish(&self, chat_id: &str, request: &LaunchRequest) -> Result<ChatView, PortError> {
        let tuning = SessionTuning {
            effort: request.effort.map(Some),
            fast: request.fast.map(Some),
            ..Default::default()
        };
        if tuning != SessionTuning::default()
            && let Err(err) = self.store_tuning(chat_id, tuning).await
        {
            tracing::warn!(chat_id, error = %err, "setting effort or fast mode failed; archiving the new chat");
            self.chats.archive_chat(chat_id, false).await;
            return Err(err);
        }
        if request.plan_mode
            && let Err(err) = self
                .chats
                .update_chat_config(chat_id, None, None, None, Some(true))
                .await
        {
            // Same reasoning as the worktree failure above: the caller never
            // learns this chat's id (the tool call fails), so an orphan here
            // would be unreachable and, with plan mode never applied,
            // misleading if anyone found it by other means. Retire it
            // instead of leaving a stray.
            tracing::warn!(chat_id, error = %err, "setting plan mode failed; archiving the new chat");
            self.chats.archive_chat(chat_id, false).await;
            return Err(PortError::Internal(format!("set plan mode: {err}")));
        }
        if let Some(title) = &request.title
            && let Err(err) = self.chats.rename_chat(chat_id, title)
        {
            tracing::warn!(chat_id, error = %err, "naming the new chat failed");
        }
        let (id, creator) = (chat_id.to_string(), request.created_by_chat_id.clone());
        let parent = request.parent_chat_id.clone();
        if let Err(err) = self
            .db
            .call(move |d| d.chats.set_agent_lineage(&id, &creator, parent.as_deref()))
            .await
        {
            // Same reasoning as the worktree and plan-mode failures above:
            // the caller never learns this chat's id, so an orphan here
            // would be unreachable and, with no recorded provenance,
            // misleading if anyone found it by other means.
            tracing::warn!(chat_id, error = %err, "recording provenance failed; archiving the new chat");
            self.chats.archive_chat(chat_id, false).await;
            return Err(PortError::Internal(format!("record provenance: {err}")));
        }
        // The live cell was built before the lineage write; pull it in so the
        // sidebar nests a child (and names its creator) without a reload.
        self.chats.refresh_agent_lineage(chat_id);
        let chat = self
            .chats
            .get_chat(chat_id)
            .ok_or_else(|| PortError::Internal(format!("launched chat {chat_id} vanished")))?;
        Ok(self.view(chat).await)
    }

    /// The chat's own tuning, which the resolver reads first.
    async fn store_tuning(&self, chat_id: &str, tuning: SessionTuning) -> Result<(), PortError> {
        let patch = ChatPatch {
            tuning,
            ..Default::default()
        };
        let (id, stored) = (chat_id.to_string(), patch.clone());
        self.db
            .call(move |d| d.chats.update(&id, &stored))
            .await
            .map_err(|err| PortError::Internal(format!("set tuning: {err}")))?;
        self.chats.sync_chat_fields(chat_id, patch);
        Ok(())
    }
}

/// A worktree of the caller's folder keeps its folders; else it must be the project's own.
async fn existing_worktree(
    project_path: &str,
    worktree_path: &str,
    folders: Option<&ChatFolders>,
) -> Result<Placement, PortError> {
    if let Some(own) = folders
        && let Ok((path, branch)) = check_existing_worktree(&own.primary, worktree_path).await
    {
        return Ok(Placement {
            worktree_path: Some(path),
            branch_name: branch,
            folders: folders.cloned(),
            ..Default::default()
        });
    }
    let (path, branch) = check_existing_worktree(project_path, worktree_path).await?;
    Ok(Placement {
        worktree_path: Some(path),
        branch_name: branch,
        ..Default::default()
    })
}
