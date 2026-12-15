//! The display compose's reads, in two steps so the sessions can be stamped
//! between them: open a reader for every native session in use, then load
//! each one's transcript. Either step reports whether it covered every
//! native, so a partial history is never pinned as a whole one.

use std::collections::HashMap;
use std::sync::Arc;

use mainframe_adapter_api::{AdapterError, AdapterSession};
use mainframe_types::chat::{Chat, ChatMessage};
use mainframe_types::segment::{NativeSessionRecord, SegmentLayout};

use super::compose::{native_cwd, native_session, natives_in_use, segments_on};
use crate::chat_manager::ChatManagerDeps;

/// The native sessions in use with their readers, in first-use order.
pub(crate) struct Opened<'a> {
    pub(crate) readers: Vec<(&'a NativeSessionRecord, Arc<dyn AdapterSession>)>,
    /// False when a native with a transcript got no reader, or the list stopped early.
    pub(crate) complete: bool,
}

/// What the natives' transcripts loaded as, keyed by native row id, and the
/// error shown in place of each segment a failed Codex read backs.
pub(super) struct Loaded {
    pub(super) messages: HashMap<String, Vec<ChatMessage>>,
    pub(super) failures: HashMap<String, String>,
    pub(super) complete: bool,
}

/// A reader for every native in use. A pending fork that cannot be read stops
/// the list at the active native, as the compose always has.
pub(crate) fn open_natives<'a>(
    deps: &dyn ChatManagerDeps,
    chat: &Chat,
    layout: &'a SegmentLayout,
) -> Opened<'a> {
    let mut opened = Opened {
        readers: Vec::new(),
        complete: false,
    };
    let Some(cwd) = native_cwd(deps, chat) else {
        return opened;
    };
    let active_native = layout.active().map(|s| s.native_session_ref.as_str());
    let mut complete = true;
    for native in natives_in_use(layout) {
        let fork_source = if active_native == Some(native.id.as_str()) {
            match deps.get_pending_fork(&chat.id) {
                Ok(pending) => pending.map(|p| p.fork_source),
                Err(error) => {
                    tracing::error!(%error, chat_id = %chat.id, "pending fork read failed");
                    deps.emit_event(mainframe_types::events::DaemonEvent::Error {
                        chat_id: Some(chat.id.clone()),
                        error: error.to_string(),
                    });
                    return opened;
                }
            }
        } else {
            None
        };
        let recorded = native.native_session_id.is_some() || fork_source.is_some();
        match native_session(deps, chat, &cwd, native, fork_source) {
            Some(session) => opened.readers.push((native, session)),
            None => complete &= !recorded,
        }
    }
    opened.complete = complete;
    opened
}

/// Loads every opened transcript. A Codex failure marks the segments it backs,
/// or fails the whole read when it backs the active one; any other failure
/// leaves its segments empty. `background` caps the parse workers.
pub(super) async fn load_natives(
    chat: &Chat,
    layout: &SegmentLayout,
    opened: &Opened<'_>,
    background: bool,
) -> Result<Loaded, AdapterError> {
    let active_native = layout.active().map(|s| s.native_session_ref.as_str());
    let mut loaded = Loaded {
        messages: HashMap::new(),
        failures: HashMap::new(),
        complete: opened.complete,
    };
    for (native, session) in &opened.readers {
        let is_active = active_native == Some(native.id.as_str());
        let read = if background {
            session.load_history_background().await
        } else {
            session.load_history().await
        };
        let error = match read {
            Ok(history) => {
                let remapped = crate::chat_manager::remap_history_for(history, &chat.id);
                loaded.messages.insert(native.id.clone(), remapped);
                continue;
            }
            Err(error) => error,
        };
        loaded.complete = false;
        if native.adapter_id == "codex" && is_active {
            return Err(error);
        }
        if native.adapter_id == "codex" {
            for segment in segments_on(layout, native) {
                loaded
                    .failures
                    .insert(segment.id.clone(), error.to_string());
            }
        } else {
            tracing::warn!(error = ?error, chat_id = %chat.id, native = %native.id, "segment history load failed");
        }
    }
    Ok(loaded)
}
