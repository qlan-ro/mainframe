use mainframe_types::seam_error::SeamError;
use mainframe_types::sync::LockExt as _;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use crate::chat_manager::{ChatManagerDeps, ChatShared};
use mainframe_adapter_api::{AdapterError, BoxFuture};
use mainframe_services::settings::read_setting;
use mainframe_types::adapter::{ExternalSession, ExternalSessionPage};
use mainframe_types::chat::{Chat, NewChat};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::events::DaemonEvent;
use mainframe_types::paths::SessionFolders;
use tokio::task::JoinHandle;
use tracing::{debug, info, warn};

use crate::lifecycle_manager::normalize_title;
use crate::title_generator::{derive_title_from_message, resolve_title_binary};
use mainframe_types::message_markers::visible_message_text;

/// 5 minutes.
const SCAN_INTERVAL_MS: u64 = 5 * 60 * 1000;

/// Injected surface — the `db.*` / `adapters.*` reads the service makes.
///
/// External-session listing is not part of the `Adapter` trait, so it is
/// abstracted here as `external_session_adapter_ids` +
/// `list_external_sessions(...)`.
pub trait ExternalSessionDeps: ChatManagerDeps {
    fn create_imported_chat(&self, new_chat: NewChat) -> Result<Chat, SeamError> {
        self.chats_create(&new_chat)
    }
    /// Adapter ids that support `listExternalSessions`, in registry order.
    fn external_session_adapter_ids(&self) -> Vec<String>;
    fn list_external_sessions<'a>(
        &'a self,
        adapter_id: &'a str,
        folders: &'a SessionFolders,
        exclude_ids: &'a [String],
        offset: i64,
        limit: i64,
    ) -> BoxFuture<'a, Result<ExternalSessionPage, AdapterError>>;
}

/// What an imported chat is titled from.
#[derive(Debug, Clone, Copy)]
pub enum ImportTitle<'a> {
    /// The session's own name, which the chat keeps.
    Name(&'a str),
    /// Titled like a new chat's first message.
    FirstPrompt(&'a str),
}

pub struct ExternalSessionService<D: ExternalSessionDeps + 'static> {
    deps: Arc<D>,
    shared: Arc<ChatShared>,
    scan_intervals: Arc<Mutex<HashMap<String, JoinHandle<()>>>>,
    last_counts: Arc<Mutex<HashMap<String, i64>>>,
    /// Held from the ownership check until the new chat owns the session.
    importing: Mutex<()>,
}

impl<D: ExternalSessionDeps + 'static> ExternalSessionService<D> {
    pub(crate) fn new(deps: Arc<D>, shared: Arc<ChatShared>) -> Self {
        Self {
            deps,
            shared,
            scan_intervals: Arc::new(Mutex::new(HashMap::new())),
            last_counts: Arc::new(Mutex::new(HashMap::new())),
            importing: Mutex::new(()),
        }
    }

    /// Reconcile transcript presence for every non-archived chat of the project
    /// that has a CLI session id, so the sidebar degraded marker appears without
    /// the chat being opened. Runs on the same cadence as the auto-scan.
    #[cfg(test)]
    pub(crate) async fn sweep_transcript_presence(&self, project_id: &str) {
        self.shared.sweep_transcript_presence(project_id).await;
    }

    /// Page of importable external sessions merged and sorted across all adapters for a project.
    pub async fn scan_page(
        &self,
        project_id: &str,
        offset: i64,
        limit: i64,
    ) -> Result<ExternalSessionPage, SeamError> {
        scan_page_impl(self.deps.as_ref(), project_id, offset, limit).await
    }

    /// Import an external session, creating a Mainframe chat for it unless a
    /// chat of any project already owns it.
    pub async fn import_session(
        &self,
        project_id: &str,
        from: ImportRequest<'_>,
    ) -> Result<Chat, SeamError> {
        let ImportRequest {
            session_id,
            adapter_id,
            ..
        } = from;
        let (worktree_path, branch_name) = self.ran_in(project_id, from.cwd).await.unzip();
        let importing = self.importing.lock_recover();
        if let Some(existing) = self.deps.find_by_external_session_id(session_id)? {
            return Ok(existing);
        }

        let mut chat = self.deps.create_imported_chat(NewChat {
            project_id: project_id.into(),
            adapter_id: adapter_id.into(),
            model: from.model.map(str::to_owned),
            worktree_path,
            branch_name: branch_name.flatten(),
            ..Default::default()
        })?;
        let mut updates = ChatPatch {
            vendor_session_id: Some(session_id.to_string()),
            ..Default::default()
        };

        let (title, prompt) = resolve_title(from.title);
        updates.title = title;
        if let Some(created) = from.created_at {
            updates.created_at = Some(created.to_string());
        }
        if let Some(modified) = from.modified_at {
            updates.updated_at = Some(modified.to_string());
        }
        self.deps.chats_update(&chat.id, &updates)?;
        drop(importing);
        apply_import_patch(&mut chat, &updates);

        info!(
            chat_id = chat.id,
            session_id, project_id, "external session imported"
        );
        self.shared.emit(DaemonEvent::ChatCreated {
            chat: chat.clone(),
            source: Some(mainframe_types::events::ChatCreatedSource::Import),
        });

        self.schedule_import_title(&chat, adapter_id, prompt);

        Ok(chat)
    }

    async fn ran_in(
        &self,
        project_id: &str,
        cwd: Option<&str>,
    ) -> Option<(String, Option<String>)> {
        let project = self.deps.projects_get_path(project_id)?;
        let worktrees = self.deps.list_worktrees(&project).await;
        import::worktree_around(&worktrees, &project, cwd?)
    }

    fn schedule_import_title(&self, chat: &Chat, adapter_id: &str, prompt: Option<String>) {
        // Fire-and-forget LLM title generation to replace the truncated title
        if let Some(prompt) = prompt {
            let deps = self.deps.clone();
            let mut chat_for_title = chat.clone();
            let shared = self.shared.clone();
            let adapter_id = adapter_id.to_string();
            tokio::spawn(async move {
                generate_import_title(
                    deps.as_ref(),
                    &shared,
                    &mut chat_for_title,
                    &prompt,
                    &adapter_id,
                )
                .await;
            });
        }
    }

    /// Start auto-scanning for a project (on project open).
    pub fn start_auto_scan(&self, project_id: &str) {
        self.stop_auto_scan(project_id);

        let deps = self.deps.clone();
        let shared = self.shared.clone();
        let last_counts = self.last_counts.clone();
        let pid = project_id.to_string();
        let handle = tokio::spawn(async move {
            let mut ticker = tokio::time::interval(Duration::from_millis(SCAN_INTERVAL_MS));
            ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            loop {
                ticker.tick().await;
                emit_count(deps.as_ref(), &last_counts, &pid).await;
                shared.sweep_transcript_presence(&pid).await;
            }
        });
        self.scan_intervals
            .lock_recover()
            .insert(project_id.to_string(), handle);
    }

    /// Stop auto-scanning for a project.
    pub fn stop_auto_scan(&self, project_id: &str) {
        let handle = self.scan_intervals.lock_recover().remove(project_id);
        if let Some(handle) = handle {
            handle.abort();
            self.last_counts.lock_recover().remove(project_id);
        }
    }

    /// Stop all auto-scans (for shutdown).
    pub fn stop_all(&self) {
        let ids: Vec<String> = self.scan_intervals.lock_recover().keys().cloned().collect();
        for id in ids {
            self.stop_auto_scan(&id);
        }
    }
}

mod import;
pub use import::ImportRequest;
mod scan;
use scan::{emit_count, generate_import_title, scan_page_impl, strip_xml_tags};

#[cfg(test)]
#[path = "external_session_service_tests.rs"]
mod tests;

/// The title to store, and the prompt a better one is generated from.
fn resolve_title(title: Option<ImportTitle<'_>>) -> (Option<String>, Option<String>) {
    let text = match title {
        Some(ImportTitle::FirstPrompt(text)) => text,
        Some(ImportTitle::Name(name)) => return (normalize_title(name), None),
        None => return (None, None),
    };
    // Drop the composer's markers (message_markers.rs) — an imported session's
    // first message carries them verbatim, and they address the agent or the
    // renderer, not the reader. This runs before strip_xml_tags because that
    // collapses newlines, which would fuse a marker block with the body into one
    // line the line-based strip then swallows whole. Both title paths consume it.
    let prompt = strip_xml_tags(&visible_message_text(text));
    if prompt.is_empty() {
        return (None, None);
    }
    (Some(derive_title_from_message(&prompt)), Some(prompt))
}

fn apply_import_patch(chat: &mut Chat, updates: &ChatPatch) {
    chat.vendor_session_id = updates.vendor_session_id.clone();
    if let Some(t) = &updates.title {
        chat.title = Some(t.clone());
    }
    if let Some(c) = &updates.created_at {
        chat.created_at = c.clone();
    }
    if let Some(u) = &updates.updated_at {
        chat.updated_at = u.clone();
    }
}
