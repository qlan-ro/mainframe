//! The per-chat projection slot: a [`DisplayProjector`] plus its
//! [`RawChanges`] journal, kept alongside the raw cache like `tool_timings`.
//! Every cache mutation records into the journal (see the table in the plan's
//! "Journal and lifecycle" section); every removal path drops the slot
//! entirely, so the next projection call rebuilds from scratch and emits a
//! `Full` delta.

use mainframe_display::{DisplayDelta, DisplayProjector, ProjectionInput, RawChange, RawChanges};
#[cfg(any(test, feature = "test-support"))]
use mainframe_types::display::DisplayMessage;
use mainframe_types::display::ToolCategories;

use super::*;

pub(crate) struct ProjectionSlot {
    /// `None` while a [`ProjectionRun`] has it, and before the first one.
    projector: Option<Box<dyn DisplayProjector>>,
    journal: RawChanges,
    /// A delta a resume snapshot produced but did not emit: the
    /// next live emission merges it in first, so a connection that never saw
    /// the snapshot's state still catches up. `None` once a live emission has
    /// consumed it.
    pending: Option<DisplayDelta>,
}

/// One step of a chat's projection, taken out of the cache so the fold runs
/// without the lock every chat shares. The caller lets one chat have one run
/// at a time (`event_handler/display_pace.rs`).
pub(crate) struct ProjectionRun {
    /// The chat's cached history as the journal left it.
    pub(crate) history: SharedHistory,
    projector: Option<Box<dyn DisplayProjector>>,
    changes: RawChanges,
    pending: Option<DisplayDelta>,
}

impl ProjectionRun {
    /// Bring the projection current over `raw` plus `overlay` and return what
    /// changed since the last emission, any pending delta included. A fresh
    /// projector always answers with a `Full` delta.
    pub(crate) fn project(
        &mut self,
        raw: &[ChatMessage],
        overlay: Option<&ChatMessage>,
        categories: Option<&ToolCategories>,
        make_projector: impl FnOnce() -> Box<dyn DisplayProjector>,
    ) -> DisplayDelta {
        let projector = self.projector.get_or_insert_with(make_projector);
        let delta = projector.project(ProjectionInput {
            raw,
            changes: std::mem::replace(&mut self.changes, RawChanges::new()),
            overlay,
            categories,
        });
        // The pending delta is older, so it is the base.
        match self.pending.take() {
            Some(pending) => pending.merge(delta),
            None => delta,
        }
    }
}

impl MessageCache {
    /// Record one raw-cache mutation into `chat_id`'s journal, when it has a
    /// live projection slot. A chat with no slot yet (never projected, or
    /// just dropped) has nothing to journal — its next projection call starts
    /// fresh and rebuilds from the raw cache directly.
    pub(crate) fn record_change(&mut self, chat_id: &str, change: RawChange) {
        self.mark_mutated(chat_id);
        if let Some(slot) = self.projections.get_mut(chat_id) {
            slot.journal.push(change);
        }
    }

    /// Drop `chat_id`'s projection slot. Called by every mutation path the
    /// plan's table marks as a full-rebuild trigger (`set`, `set_and_snapshot`,
    /// `delete`, `release`, eviction).
    pub(crate) fn drop_projection(&mut self, chat_id: &str) {
        self.mark_mutated(chat_id);
        self.projections.remove(chat_id);
    }

    /// Start a run of `chat_id`'s projection. Changes made while it runs go
    /// into a fresh journal for the next one.
    pub(crate) fn begin_projection(&mut self, chat_id: &str) -> ProjectionRun {
        let slot = self
            .projections
            .entry(chat_id.to_string())
            .or_insert_with(|| ProjectionSlot {
                projector: None,
                journal: RawChanges::new(),
                pending: None,
            });
        ProjectionRun {
            projector: slot.projector.take(),
            changes: std::mem::replace(&mut slot.journal, RawChanges::new()),
            pending: slot.pending.take(),
            history: self.shared(chat_id).unwrap_or_default(),
        }
    }

    /// End a run. `pending` is what it projected but did not emit. A slot
    /// dropped meanwhile stays dropped: its history was replaced.
    pub(crate) fn end_projection(
        &mut self,
        chat_id: &str,
        run: ProjectionRun,
        pending: Option<DisplayDelta>,
    ) {
        if let Some(slot) = self.projections.get_mut(chat_id) {
            slot.projector = run.projector;
            slot.pending = pending;
        }
    }

    /// The ordinals a snapshot read projected that no live emission has
    /// carried yet (the pending delta's), every ordinal for a full one: a
    /// reader whose snapshot ran ahead of the revisions delivered so far gets
    /// them with the next emission.
    pub fn unemitted_ordinals(&self, chat_id: &str) -> Vec<usize> {
        let pending = self
            .projections
            .get(chat_id)
            .and_then(|slot| slot.pending.as_ref());
        match pending {
            Some(delta) if delta.full => (0..delta.len).collect(),
            Some(delta) => delta.changes.iter().map(|(pos, _)| *pos).collect(),
            None => Vec::new(),
        }
    }
}

/// A whole run under one borrow, for tests that own their cache.
#[cfg(any(test, feature = "test-support"))]
impl MessageCache {
    pub fn project_display(
        &mut self,
        chat_id: &str,
        overlay: Option<&ChatMessage>,
        categories: Option<&ToolCategories>,
        make_projector: impl FnOnce() -> Box<dyn DisplayProjector>,
    ) -> DisplayDelta {
        let mut run = self.begin_projection(chat_id);
        let history = std::mem::take(&mut run.history);
        let delta = run.project(&history, overlay, categories, make_projector);
        self.end_projection(chat_id, run, None);
        delta
    }

    pub fn display_snapshot(
        &mut self,
        chat_id: &str,
        raw: &[ChatMessage],
        overlay: Option<&ChatMessage>,
        categories: Option<&ToolCategories>,
        make_projector: impl FnOnce() -> Box<dyn DisplayProjector>,
    ) -> Vec<DisplayMessage> {
        let mut run = self.begin_projection(chat_id);
        let delta = run.project(raw, overlay, categories, make_projector);
        let messages = delta.snapshot.materialize();
        self.end_projection(chat_id, run, Some(delta));
        messages
    }
}

#[cfg(test)]
#[path = "projection_tests.rs"]
mod tests;
