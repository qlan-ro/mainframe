//! Helpers shared by the chat facade and its managers.
use super::*;
use mainframe_types::sync::LockExt as _;

pub(crate) fn holds_turn_queue(adapter_id: &str) -> bool {
    matches!(adapter_id, "claude" | "codex" | "agy")
}

pub(crate) fn is_working(chat: &Chat) -> bool {
    chat.process_state == Some(Some(ProcessState::Working))
}

/// A server left running is no work: it would keep an answered chat spinning.
pub(crate) fn background_works(live: &[BackgroundTask]) -> bool {
    live.iter().any(|task| task.port.is_none())
}

/// `enrichChat` — set displayStatus/isRunning/backgroundActivity/directory signals.
/// Mutates in place. `live_tasks` is `tracker.listLive(chat.id)`. `side_chat_waiting`
/// says whether this chat's side chat waits for the person, `None` without one
/// — `display_status`/`is_running` stay this chat's own so the fork-availability gate
/// (which reads `hasPending`) is unaffected.
pub(super) fn enrich_chat(
    chat: &mut Chat,
    has_pending: bool,
    live_tasks: &[BackgroundTask],
    project_path: Option<&str>,
    side_chat_waiting: Option<bool>,
) {
    let working = is_working(chat);
    // Live background work broadens the sidebar 'working' state, but never
    // isRunning — the composer/thread indicator stays main-turn-only.
    chat.display_status = Some(if has_pending {
        DisplayStatus::Waiting
    } else if working
        || background_works(live_tasks)
        || chat.orchestration.has_running_delegated_task
    {
        DisplayStatus::Working
    } else {
        DisplayStatus::Idle
    });
    chat.is_running = Some(working && !has_pending);
    let activity_tasks: Vec<_> = live_tasks.iter().map(to_activity_task).collect();
    chat.background_activity = derive_background_activity(&activity_tasks);
    chat.worktree_missing = Some(
        chat.worktree_path
            .as_ref()
            .map(|p| !is_worktree_present(p))
            .unwrap_or(false),
    );
    let missing_path = match chat.worktree_path.as_deref() {
        Some(path) if !is_worktree_present(path) => Some(path),
        Some(_) => None,
        None => chat
            .bound_project_path
            .as_deref()
            .or(project_path)
            .filter(|path| !is_directory_present(path)),
    };
    chat.directory_missing = Some(missing_path.is_some());
    chat.missing_directory_path = missing_path.map(str::to_string);
    chat.missing_input_folders =
        Some(crate::chat_cwd::missing_input_folders(chat)).filter(|missing| !missing.is_empty());
    chat.side_chat_waiting = side_chat_waiting;
}

/// `ChatManager.applyTuning` — live-apply resolved tuning to the running session.
/// Shared by the facade method and the config manager's `apply_tuning` dep (a model
/// switch re-resolves + re-applies). No live session → applied at next spawn.
pub(crate) async fn apply_tuning_impl(
    active_chats: &Registry,
    deps: &Arc<dyn ChatManagerDeps>,
    chat_id: &str,
) {
    let Some(cell) = active_chats.get(chat_id).map(|c| c.value().clone()) else {
        return;
    };
    let session = cell.lock_recover().session.clone();
    let Some(session) = session else {
        return;
    };
    let model = session.effort().model;
    let Some(resolved) = deps.resolve_tuning(chat_id, model.as_deref()).await else {
        return;
    };
    if let Err(err) = session.apply_tuning(resolved.clone()).await {
        tracing::warn!(error = ?err, chat_id, "live applyTuning failed");
        return;
    }
    let mut active = cell.lock_recover();
    let current = active.session.as_ref();
    if current.is_some_and(|current| Arc::ptr_eq(current, &session)) {
        active.tuning = Some(resolved);
    }
}

/// Composes a multi-segment chat's history; `None` for a single-segment chat
/// (or a deps impl without segments), whose one session loads as before.
pub(crate) async fn compose_if_multi(
    deps: &dyn ChatManagerDeps,
    chat_id: &str,
) -> Option<Result<crate::segments::compose::Composed, mainframe_adapter_api::AdapterError>> {
    let (chat, layout) = composed_chat(deps, chat_id)?;
    Some(crate::segments::compose::compose(deps, &chat, &layout).await)
}

/// A multi-segment chat's row and layout; `None` for a single-segment chat or
/// a failed row read (reported as an error event).
pub(crate) fn composed_chat(
    deps: &dyn ChatManagerDeps,
    chat_id: &str,
) -> Option<(Chat, mainframe_types::segment::SegmentLayout)> {
    let store = deps.segment_store()?;
    let layout = store
        .layout(chat_id)
        .filter(mainframe_types::segment::SegmentLayout::is_multi_segment)?;
    let chat = match deps.chats_get(chat_id) {
        Ok(chat) => chat?,
        Err(error) => {
            tracing::error!(%error, chat_id, "history storage read failed");
            deps.emit_event(DaemonEvent::Error {
                chat_id: Some(chat_id.into()),
                error: error.to_string(),
            });
            return None;
        }
    };
    Some((chat, layout))
}

// Unsent forks use their persisted source because they have no provider session yet.
pub(crate) fn build_history_session(
    deps: &Arc<dyn ChatManagerDeps>,
    chat: &Chat,
    chat_id: &str,
) -> Option<Arc<dyn AdapterSession>> {
    let own_id = chat.vendor_session_id.clone();
    let fork_source = match deps.get_pending_fork(chat_id) {
        Ok(value) => value,
        Err(error) => {
            tracing::error!(%error, chat_id, "pending fork read failed");
            deps.emit_event(DaemonEvent::Error {
                chat_id: Some(chat_id.into()),
                error: error.to_string(),
            });
            return None;
        }
    }
    .map(|p| p.fork_source);
    if own_id.is_none() && fork_source.is_none() {
        return None;
    }
    let cwd = crate::chat_cwd::chat_cwd(chat, deps.projects_get_path(&chat.project_id))?;
    deps.create_session(
        &chat.adapter_id,
        SessionOptions {
            codex_home: None,
            project_path: cwd,
            chat_id: own_id,
            mainframe_chat_id: chat_id.to_string(),
            session_file_path: chat.session_file_path.clone(),
            fork_source,
        },
    )
}

/// A loaded transcript as the chat's own messages: what the user typed
/// ([`typed_history`](crate::typed_history())), under the Mainframe chat id rather than the provider's.
pub(crate) fn remap_history(history: Vec<ChatMessage>, chat_id: &str) -> Vec<ChatMessage> {
    crate::typed_history(history)
        .into_iter()
        .map(|mut m| {
            m.chat_id = chat_id.to_string();
            m
        })
        .collect()
}

pub(super) use mainframe_types::time::now_ms;

#[cfg(test)]
#[path = "shared_history_tests.rs"]
mod history_tests;
