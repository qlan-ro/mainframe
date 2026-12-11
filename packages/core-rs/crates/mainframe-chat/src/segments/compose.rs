//! Multi-segment history: one load per native session, each transcript split
//! back into its segments by marker, dividers between segments, assembled in
//! ordinal order. Single-segment chats never come here (the legacy
//! single-session load stays their path).

use std::collections::HashMap;
use std::sync::Arc;

use mainframe_adapter_api::{AdapterError, AdapterSession};

use mainframe_types::adapter::SessionOptions;
use mainframe_types::chat::{Chat, ChatMessage};
use mainframe_types::segment::{NativeSessionRecord, SegmentLayout, SegmentRecord};

use super::divider::divider_for;
use super::partition::{bound, partition};
use crate::chat_manager::ChatManagerDeps;

/// The composed history and where the active segment's slice starts — the
/// only slice a dangling permission may be restored from.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Composed {
    pub messages: Vec<ChatMessage>,
    pub active_from: usize,
}

pub async fn compose(
    deps: &dyn ChatManagerDeps,
    chat: &Chat,
    layout: &SegmentLayout,
) -> Result<Composed, AdapterError> {
    let mut failures = HashMap::new();
    let loaded = load_natives(deps, chat, layout, &mut failures).await?;
    let name_of = |adapter_id: &str| deps.adapter_fork_info(adapter_id).name;
    Ok(assemble_with_failures(
        &chat.id, layout, loaded, &name_of, failures,
    ))
}

/// Native rows in first-use order, each once.
pub(super) fn natives_in_use(layout: &SegmentLayout) -> Vec<&NativeSessionRecord> {
    let mut out: Vec<&NativeSessionRecord> = Vec::new();
    for segment in &layout.segments {
        if let Some(native) = layout.native(&segment.native_session_ref)
            && !out.iter().any(|n| n.id == native.id)
        {
            out.push(native);
        }
    }
    out
}

async fn load_natives(
    deps: &dyn ChatManagerDeps,
    chat: &Chat,
    layout: &SegmentLayout,
    failures: &mut HashMap<String, String>,
) -> Result<HashMap<String, Vec<ChatMessage>>, AdapterError> {
    let mut loaded = HashMap::new();
    let Some(cwd) = native_cwd(deps, chat) else {
        return Ok(loaded);
    };
    let active_native = layout.active().map(|s| s.native_session_ref.clone());
    for native in natives_in_use(layout) {
        let is_active = active_native.as_deref() == Some(native.id.as_str());
        let fork_source = if is_active {
            match deps.get_pending_fork(&chat.id) {
                Ok(pending) => pending.map(|p| p.fork_source),
                Err(error) => {
                    tracing::error!(%error, chat_id = %chat.id, "pending fork read failed");
                    deps.emit_event(mainframe_types::events::DaemonEvent::Error {
                        chat_id: Some(chat.id.clone()),
                        error: error.to_string(),
                    });
                    return Ok(loaded);
                }
            }
        } else {
            None
        };
        let Some(session) = native_session(deps, chat, &cwd, native, fork_source) else {
            continue;
        };
        match session.load_history().await {
            Ok(history) => {
                let remapped = crate::chat_manager::remap_history_for(history, &chat.id);
                loaded.insert(native.id.clone(), remapped);
            }
            Err(error) if native.adapter_id == "codex" && is_active => return Err(error),
            Err(error) if native.adapter_id == "codex" => {
                for segment in segments_on(layout, native) {
                    failures.insert(segment.id.clone(), error.to_string());
                }
            }
            Err(err) => {
                tracing::warn!(error = ?err, chat_id = %chat.id, native = %native.id, "segment history load failed")
            }
        }
    }
    Ok(loaded)
}

/// Pure assembly over already-loaded transcripts (keyed by native row id).
pub fn assemble(
    chat_id: &str,
    layout: &SegmentLayout,
    loaded: HashMap<String, Vec<ChatMessage>>,
    name_of: &dyn Fn(&str) -> String,
) -> Composed {
    assemble_with_failures(chat_id, layout, loaded, name_of, HashMap::new())
}

fn assemble_with_failures(
    chat_id: &str,
    layout: &SegmentLayout,
    mut loaded: HashMap<String, Vec<ChatMessage>>,
    name_of: &dyn Fn(&str) -> String,
    mut failures: HashMap<String, String>,
) -> Composed {
    let mut slices: HashMap<String, Vec<ChatMessage>> = HashMap::new();
    for native in natives_in_use(layout) {
        let messages = loaded.remove(&native.id).unwrap_or_default();
        slices.extend(slices_of(layout, native, messages));
    }
    let mut out = Composed::default();
    for (index, segment) in layout.segments.iter().enumerate() {
        if index > 0
            && let Some(divider) = divider_for(chat_id, layout, &segment.id, name_of)
        {
            out.messages.push(divider);
        }
        if segment.is_active() {
            out.active_from = out.messages.len();
        }
        if let Some(error) = failures.remove(&segment.id) {
            out.messages
                .push(segment_load_error(chat_id, segment, error));
        }
        out.messages
            .extend(slices.remove(&segment.id).unwrap_or_default());
    }
    out
}

pub(crate) const SEGMENT_LOAD_ERROR_PREFIX: &str = "segment-load-error-";

pub(crate) async fn retry_failed_segments(
    deps: &dyn ChatManagerDeps,
    chat: &Chat,
    marker_ids: &[String],
) -> HashMap<String, Vec<ChatMessage>> {
    let (Some(layout), Some(cwd)) = (
        deps.segment_store()
            .and_then(|store| store.layout(&chat.id)),
        native_cwd(deps, chat),
    ) else {
        return HashMap::new();
    };
    let mut replacements = HashMap::new();
    for native in natives_in_use(&layout) {
        let targets: Vec<_> = segments_on(&layout, native)
            .into_iter()
            .filter_map(|segment| {
                let marker = format!("{SEGMENT_LOAD_ERROR_PREFIX}{}", segment.id);
                marker_ids.contains(&marker).then_some((marker, segment))
            })
            .collect();
        if targets.is_empty() {
            continue;
        }
        let Some(session) = native_session(deps, chat, &cwd, native, None) else {
            continue;
        };
        match session.load_history().await {
            Ok(history) => {
                let remapped = crate::chat_manager::remap_history_for(history, &chat.id);
                let mut slices = slices_of(&layout, native, remapped);
                for (marker, segment) in targets {
                    replacements.insert(marker, slices.remove(&segment.id).unwrap_or_default());
                }
            }
            Err(error) => {
                for (marker, segment) in targets {
                    replacements.insert(
                        marker,
                        vec![segment_load_error(&chat.id, segment, error.to_string())],
                    );
                }
            }
        }
    }
    replacements
}

fn segment_load_error(chat_id: &str, segment: &SegmentRecord, error: String) -> ChatMessage {
    use mainframe_types::chat::{ChatMessageType, MessageContent};
    ChatMessage {
        id: format!("{SEGMENT_LOAD_ERROR_PREFIX}{}", segment.id),
        chat_id: chat_id.to_owned(),
        r#type: ChatMessageType::System,
        content: vec![MessageContent::Leaf(
            mainframe_types::content::LeafContent::Text {
                text: error,
                parent_tool_use_id: None,
            },
        )],
        timestamp: segment.created_at.clone(),
        metadata: None,
    }
}

/// The segments `native` backs in `layout`.
pub(super) fn segments_on<'a>(
    layout: &'a SegmentLayout,
    native: &NativeSessionRecord,
) -> Vec<&'a SegmentRecord> {
    layout
        .segments
        .iter()
        .filter(|s| s.native_session_ref == native.id)
        .collect()
}

/// One native session's transcript split into the segments it backs, a
/// borrowed session's segments cut at their owner's end.
pub(super) fn slices_of(
    layout: &SegmentLayout,
    native: &NativeSessionRecord,
    messages: Vec<ChatMessage>,
) -> HashMap<String, Vec<ChatMessage>> {
    let on_native = segments_on(layout, native);
    let owned = native.borrowed_from_chat_id.is_none();
    let mut slices = partition(messages, &on_native, owned);
    if !owned {
        for (segment_id, slice) in slices.iter_mut() {
            if let Some(s) = on_native.iter().find(|s| s.id == *segment_id) {
                *slice = bound(
                    std::mem::take(slice),
                    s.end_bound_message_id.as_deref(),
                    s.end_bound_at.as_deref(),
                );
            }
        }
    }
    slices
}

/// A history-reading session on `native`; `None` when it has nothing to read
/// (no provider id and no fork source) or the adapter is unknown.
pub(super) fn native_session(
    deps: &dyn ChatManagerDeps,
    chat: &Chat,
    cwd: &str,
    native: &NativeSessionRecord,
    fork_source: Option<mainframe_types::adapter::ForkSource>,
) -> Option<Arc<dyn AdapterSession>> {
    if native.native_session_id.is_none() && fork_source.is_none() {
        return None;
    }
    let options = SessionOptions {
        codex_home: None,
        project_path: cwd.to_string(),
        chat_id: native.native_session_id.clone(),
        mainframe_chat_id: chat.id.clone(),
        session_file_path: native.session_file_path.clone(),
        fork_source,
    };
    deps.create_session(&native.adapter_id, options)
}

pub(super) fn native_cwd(deps: &dyn ChatManagerDeps, chat: &Chat) -> Option<String> {
    let project_path = deps.projects_get_path(&chat.project_id)?;
    crate::chat_cwd::chat_cwd(
        chat.worktree_path.as_deref(),
        chat.scratch_path.as_deref(),
        Some(project_path),
    )
}
