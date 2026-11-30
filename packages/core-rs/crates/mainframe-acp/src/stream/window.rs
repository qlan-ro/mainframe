use std::collections::HashSet;

use super::SessionStream;
use crate::{EncodedDelta, EncodedItem, history_window};

pub(super) struct WindowStream {
    pub chat_id: String,
    pub floor: Option<(usize, String)>,
    pub blocked: bool,
}

impl SessionStream {
    pub fn enable_window(&mut self, chat_id: &str) {
        self.window = Some(Box::new(WindowStream {
            chat_id: chat_id.into(),
            floor: None,
            blocked: false,
        }));
    }

    pub fn seed_window(&mut self, chat_id: &str, containers: &[Vec<EncodedItem>]) {
        self.enable_window(chat_id);
        if let Some(window) = &mut self.window {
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
    /// `containers`, the full history's encoding (`SessionState::restamp_held`).
    /// Ordinal-free: a window built from adapter pages has its own ordinals.
    pub fn restamp_held(
        &mut self,
        containers: &[Vec<EncodedItem>],
        now_ms: i64,
    ) -> Vec<crate::ThrottledFrame> {
        let updates = self.state.restamp_held(containers);
        self.push_all(updates, now_ms)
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
        _len: usize,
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

    pub(super) fn window_delta(
        &mut self,
        delta: &EncodedDelta,
        full: impl FnOnce() -> Vec<Vec<EncodedItem>>,
    ) -> Result<EncodedDelta, Option<String>> {
        let Some(window) = &mut self.window else {
            return Ok(delta.clone());
        };
        if window.blocked {
            return Err(None);
        }
        let mut delta = delta.clone();
        if window.floor.is_none() {
            initialize_floor(window, &mut delta, full);
        }
        let Some((floor, id)) = &window.floor else {
            return Ok(delta);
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
        Ok(delta)
    }
}

fn initialize_floor(
    window: &mut WindowStream,
    delta: &mut EncodedDelta,
    full: impl FnOnce() -> Vec<Vec<EncodedItem>>,
) {
    let containers = if delta.full {
        delta
            .changes
            .iter()
            .map(|(_, items)| items.clone())
            .collect()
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
