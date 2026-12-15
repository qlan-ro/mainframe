//! What a composed chat's full history is pinned to, so its persisted first
//! window is trusted only while every part of it holds: the layout it was
//! composed from (segments, bounds, natives, handoffs) and each native
//! session's transcript files, dependencies and adapter state. One
//! `HistoryValidation` carries them all: the fingerprint covers every
//! reader's files under a context naming the layout, and `adapter_state` is
//! each reader's state in first-use order.

use std::sync::Arc;

use mainframe_adapter_api::{AdapterError, AdapterSession, HistoryDependency};
use mainframe_types::chat::Chat;
use mainframe_types::segment::SegmentLayout;
use serde_json::{Value, json};

use super::compose::{Composed, compose_opened};
use super::native_load::open_natives;
use crate::chat_manager::ChatManagerDeps;
use crate::history_cache::{HistoryFingerprint, HistorySnapshotCache};
use crate::history_validation::HistoryValidation;

/// The context a composed load is pinned under: the chat's own history
/// context and every layout field the compose reads.
pub(crate) fn pin_context(history_context: &str, layout: &SegmentLayout) -> Option<String> {
    let segments: Vec<Value> = layout
        .segments
        .iter()
        .map(|s| {
            json!([
                s.id,
                s.ordinal,
                s.native_session_ref,
                s.kind,
                s.start_marker,
                s.end_bound_message_id,
                s.end_bound_at,
                s.first_message_id,
                s.last_message_id,
                s.turn_count,
                s.total_cost,
                s.total_tokens_input,
                s.total_tokens_output,
                s.created_at,
                s.closed_at,
            ])
        })
        .collect();
    let natives: Vec<Value> = layout
        .natives
        .iter()
        .map(|n| {
            json!([
                n.id,
                n.adapter_id,
                n.native_session_id,
                n.session_file_path,
                n.borrowed_from_chat_id,
                n.model,
            ])
        })
        .collect();
    let handoffs: Vec<Value> = layout
        .handoffs
        .iter()
        .map(|h| json!([h.id, h.target_segment_id, h.summary()]))
        .collect();
    serde_json::to_string(&json!([history_context, segments, natives, handoffs])).ok()
}

/// A full compose, and what it is pinned to when every native loaded and
/// nothing it read moved during the read.
pub(crate) async fn compose_pinned(
    deps: &dyn ChatManagerDeps,
    chat: &Chat,
    layout: &SegmentLayout,
    context: Option<String>,
    background: bool,
) -> Result<(Composed, Option<HistoryValidation>), AdapterError> {
    let opened = open_natives(deps, chat, layout);
    let readers: Vec<_> = opened.readers.iter().map(|(_, s)| Arc::clone(s)).collect();
    let before = match &context {
        Some(context) if opened.complete => fingerprint(&readers, context).await,
        _ => None,
    };
    let (composed, complete) = compose_opened(deps, chat, layout, &opened, background).await?;
    let validation = match (before, context) {
        (Some(before), Some(context)) if complete && !composed.messages.is_empty() => {
            settle(&readers, &context, before).await
        }
        _ => None,
    };
    Ok((composed, validation))
}

/// Whether `validation` still describes what a compose of `layout` would read.
pub(crate) async fn validate(
    deps: &dyn ChatManagerDeps,
    chat: &Chat,
    layout: &SegmentLayout,
    context: &str,
    validation: &HistoryValidation,
) -> bool {
    let opened = open_natives(deps, chat, layout);
    let readers: Vec<_> = opened.readers.iter().map(|(_, s)| Arc::clone(s)).collect();
    let Value::Array(states) = &validation.adapter_state else {
        return false;
    };
    if !opened.complete
        || states.len() != readers.len()
        || fingerprint(&readers, context).await.as_ref() != Some(&validation.fingerprint)
        || !all_current(&validation.dependencies).await
    {
        return false;
    }
    for (reader, state) in readers.iter().zip(states) {
        if !reader.validate_history_state(state).await {
            return false;
        }
    }
    fingerprint(&readers, context).await.as_ref() == Some(&validation.fingerprint)
}

/// Every reader's files under `context`; `None` when a reader names none (its
/// adapter opts out of caching) or a file cannot be read.
async fn fingerprint(
    readers: &[Arc<dyn AdapterSession>],
    context: &str,
) -> Option<HistoryFingerprint> {
    let mut sources = Vec::new();
    for reader in readers {
        let own = reader.history_sources().await;
        if own.is_empty() {
            return None;
        }
        sources.extend(own);
    }
    HistorySnapshotCache::fingerprint_of(&sources, context).await
}

async fn settle(
    readers: &[Arc<dyn AdapterSession>],
    context: &str,
    before: HistoryFingerprint,
) -> Option<HistoryValidation> {
    if fingerprint(readers, context).await.as_ref() != Some(&before) {
        return None;
    }
    let mut dependencies = Vec::new();
    let mut states = Vec::with_capacity(readers.len());
    for reader in readers {
        dependencies.extend(reader.history_dependencies()?);
        let state = reader.history_state();
        if !reader.validate_history_state(&state).await {
            return None;
        }
        states.push(state);
    }
    all_current(&dependencies)
        .await
        .then(|| HistoryValidation::new(before, dependencies, Value::Array(states)))
}

async fn all_current(dependencies: &[HistoryDependency]) -> bool {
    for dependency in dependencies {
        if !dependency.is_current().await {
            return false;
        }
    }
    true
}
