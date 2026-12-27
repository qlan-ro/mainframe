use std::borrow::Cow;
use std::collections::HashSet;

use super::SessionStream;
use crate::{EncodedDelta, EncodedItem, ThrottledFrame, history_window};

pub(super) struct WindowStream {
    pub chat_id: String,
    pub floor: Option<(usize, String)>,
    pub blocked: bool,
    /// The floor and container ordinals count a partial list (a first window read from adapter
    /// pages) until the stream is rebased onto the whole transcript (`rebase_window`).
    pub partial: bool,
}

impl WindowStream {
    /// Whether `delta` only touches containers after the floor's, so the
    /// window holds everything in it.
    fn is_past_floor(&self, delta: &EncodedDelta) -> bool {
        self.floor.as_ref().is_some_and(|(floor, _)| {
            !delta.full && delta.len > *floor && delta.changes.iter().all(|(pos, _)| pos > floor)
        })
    }
}

impl SessionStream {
    pub fn enable_window(&mut self, chat_id: &str) {
        self.window = Some(Box::new(WindowStream {
            chat_id: chat_id.into(),
            floor: None,
            blocked: false,
            partial: false,
        }));
    }

    /// `partial`: `containers` were encoded from a partial list, so the stream is rebased onto
    /// the whole transcript before anything counted against it is applied.
    pub fn seed_window(&mut self, chat_id: &str, containers: &[Vec<EncodedItem>], partial: bool) {
        self.enable_window(chat_id);
        if let Some(window) = &mut self.window {
            window.partial = partial;
            window.floor = containers
                .iter()
                .enumerate()
                .find_map(|(pos, items)| items.first().map(|item| (pos, item.id().to_string())));
        }
    }

    pub fn set_history_floor(&mut self, id: &str) {
        if let Some(window) = &mut self.window
            && let Some(pos) = self.state.container_position(id)
        {
            window.floor = Some((pos, id.to_owned()));
        }
    }

    /// Raises the floor to `id`, an item the stream already holds at or after it (a later item of
    /// the same container counts). Returns false and changes nothing for an unknown item, one
    /// before the floor, or a stream with no floor. The items of the containers it passes are
    /// forgotten, so a later page that brings them back replaces them. The client uses it after
    /// cutting its loaded window back to the newest page, so a page requested before the new floor
    /// is accepted again.
    pub fn raise_history_floor(&mut self, id: &str) -> bool {
        let Some(window) = &mut self.window else {
            return false;
        };
        let (Some((_, floor_id)), false) = (&window.floor, window.blocked) else {
            return false;
        };
        let Some(new) = self.state.item_offset(id) else {
            return false;
        };
        // The floor item itself may have been forgotten by an earlier raise; its container still orders.
        let current = self
            .state
            .item_offset(floor_id)
            .or_else(|| window.floor.as_ref().map(|(pos, _)| (*pos, 0)));
        if current.is_some_and(|current| new < current) {
            return false;
        }
        self.state.forget_before(new.0);
        window.floor = Some((new.0, id.to_owned()));
        true
    }

    /// Re-stamps the items this stream holds whose turn stamp differs in
    /// `containers`, the full history's encoding (`SessionState::restamp_held`),
    /// matching them by id. A window built from adapter pages is first rebased
    /// onto `containers`' ordinals (`rebase_window`), or resyncs.
    pub fn restamp_held(
        &mut self,
        containers: &[Vec<EncodedItem>],
        now_ms: i64,
    ) -> Vec<ThrottledFrame> {
        if let Err(frames) = self.rebase_window(containers, |_| false, now_ms) {
            return frames;
        }
        let updates = self.state.restamp_held(containers);
        self.push_all(updates, now_ms)
    }

    /// Whether the window still counts the partial list it was seeded from.
    pub fn rebase_pending(&self) -> bool {
        self.window.as_ref().is_some_and(|window| window.partial)
    }

    /// Moves a window seeded from a partial list onto `canonical`, the whole transcript's
    /// encoding (or its tail, empty before it): the floor and every held container shift
    /// together, and held items keep their content and previews. Once only; a no-op for any
    /// other stream. `changed` names ordinals a revision still to be applied rewrites, so a
    /// container appended after the held tail, or a held id gone from one, is accounted for.
    /// When the held ids do not map onto `canonical` (its tail diverged), the stream blocks
    /// and the frames due, ending in a resync, are the error.
    pub fn rebase_window(
        &mut self,
        canonical: &[Vec<EncodedItem>],
        changed: impl Fn(usize) -> bool,
        now_ms: i64,
    ) -> Result<(), Vec<ThrottledFrame>> {
        self.rebase_onto(canonical, changed).map_err(|resync| {
            let mut frames = self.throttle.flush(now_ms);
            frames.push(ThrottledFrame::Raw(resync));
            frames
        })
    }

    fn rebase_onto(
        &mut self,
        canonical: &[Vec<EncodedItem>],
        changed: impl Fn(usize) -> bool,
    ) -> Result<(), String> {
        let Some(window) = self.window.as_mut().filter(|window| window.partial) else {
            return Ok(());
        };
        window.partial = false;
        if window.blocked {
            return Ok(());
        }
        let floor = self
            .state
            .rebase(canonical, changed)
            .and_then(|shift| match &window.floor {
                Some((pos, id)) => pos
                    .checked_add_signed(shift)
                    .map(|pos| Some((pos, id.clone()))),
                None => Some(None),
            });
        let Some(floor) = floor else {
            window.blocked = true;
            return Err(serde_json::json!(crate::resync_notification(&window.chat_id)).to_string());
        };
        window.floor = floor;
        Ok(())
    }

    pub fn history_floor(&self) -> Option<&str> {
        self.window
            .as_ref()
            .filter(|w| !w.blocked)
            .and_then(|w| w.floor.as_ref().map(|(_, id)| id.as_str()))
    }

    pub fn prepend_history(
        &mut self,
        start: usize,
        containers: &[Vec<EncodedItem>],
        previews: HashSet<String>,
    ) {
        self.state.prepend_containers(start, containers, previews);
        if let Some(window) = &mut self.window {
            window.floor = containers
                .iter()
                .enumerate()
                .find_map(|(pos, items)| {
                    items
                        .first()
                        .map(|item| (pos + start, item.id().to_string()))
                })
                .or_else(|| window.floor.clone());
        }
    }

    /// A revision reaching a window that still counts a partial list rebases it first, onto the
    /// whole transcript the revision belongs to; the containers it rewrites may differ.
    pub(super) fn window_delta<'d>(
        &mut self,
        delta: &'d EncodedDelta,
        full: impl FnOnce() -> Vec<Vec<EncodedItem>>,
    ) -> Result<Cow<'d, EncodedDelta>, Option<String>> {
        if !self.rebase_pending() {
            return self.windowed_delta(delta, full);
        }
        let canonical = if delta.full {
            delta.clone().into_containers()
        } else {
            full()
        };
        let changed: HashSet<usize> = delta.changes.iter().map(|(pos, _)| *pos).collect();
        self.rebase_onto(&canonical, |pos| changed.contains(&pos))
            .map_err(Some)?;
        self.windowed_delta(delta, move || canonical)
    }

    fn windowed_delta<'d>(
        &mut self,
        delta: &'d EncodedDelta,
        full: impl FnOnce() -> Vec<Vec<EncodedItem>>,
    ) -> Result<Cow<'d, EncodedDelta>, Option<String>> {
        let Some(window) = &mut self.window else {
            return Ok(Cow::Borrowed(delta));
        };
        if window.blocked {
            return Err(None);
        }
        if window.is_past_floor(delta) {
            return Ok(Cow::Borrowed(delta));
        }
        let mut delta = delta.clone();
        if window.floor.is_none() {
            initialize_floor(window, &mut delta, full);
        }
        let Some((floor, id)) = &window.floor else {
            return Ok(Cow::Owned(delta));
        };
        let mismatched = delta.len <= *floor
            || delta
                .changes
                .iter()
                .any(|(pos, items)| pos == floor && !items.iter().any(|item| item.id() == id));
        delta.changes.retain(|(pos, _)| pos >= floor);
        let mut new_context = false;
        for (pos, items) in &mut delta.changes {
            if pos == floor {
                crate::item_window::retain_floor(items, id);
                new_context |= items
                    .iter()
                    .take_while(|item| item.id() != id)
                    .any(|item| !self.state.holds_item(item.id()));
            }
        }
        if mismatched || new_context {
            window.blocked = true;
            return Err(Some(
                serde_json::json!(crate::resync_notification(&window.chat_id)).to_string(),
            ));
        }
        // Preserve absolute ordinals when a full delta becomes a sparse window.
        if delta.full {
            delta.full = false;
            self.state.seed_containers(&vec![Vec::new(); delta.len]);
        }
        Ok(Cow::Owned(delta))
    }
}

fn initialize_floor(
    window: &mut WindowStream,
    delta: &mut EncodedDelta,
    full: impl FnOnce() -> Vec<Vec<EncodedItem>>,
) {
    let containers = if delta.full {
        std::mem::take(delta).into_containers()
    } else {
        full()
    };
    let start = history_window::snap_encoded(
        &containers,
        containers
            .len()
            .saturating_sub(history_window::DEFAULT_CONTAINERS),
    );
    window.floor = containers
        .iter()
        .enumerate()
        .skip(start)
        .find_map(|(pos, items)| items.first().map(|item| (pos, item.id().to_string())));
    *delta = EncodedDelta::full(containers);
}

#[cfg(test)]
#[path = "window_rebase_tests.rs"]
mod rebase_tests;
