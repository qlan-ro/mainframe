//! Sub-agent cards as a turn-rows connection holds them (#467): every
//! container this state takes in is cut to each card's last steps first
//! (`encoder::trim_subagent_steps`), on the live path, the resume seed and
//! history prepends alike. A later revision then diffs against that same cut
//! form and never re-creates a step the client was not sent.

use std::borrow::Cow;

use super::SessionState;
use crate::encoder::delta::EncodedDelta;
use crate::encoder::{EncodedItem, has_subagent_card, trim_subagent_steps};

fn cut(items: &[EncodedItem]) -> Vec<EncodedItem> {
    let mut items = items.to_vec();
    trim_subagent_steps(&mut items);
    items
}

impl SessionState {
    /// Hold each sub-agent card with its last steps only. Set once, before
    /// the state is seeded.
    pub fn set_subagent_preview(&mut self, on: bool) {
        self.subagent_preview = on;
    }

    /// `containers` as this state holds them.
    pub(super) fn shape_containers<'a>(
        &self,
        containers: &'a [Vec<EncodedItem>],
    ) -> Cow<'a, [Vec<EncodedItem>]> {
        if !self.subagent_preview || !containers.iter().any(|items| has_subagent_card(items)) {
            return Cow::Borrowed(containers);
        }
        Cow::Owned(containers.iter().map(|items| cut(items)).collect())
    }

    /// `delta` with its changed containers as this state holds them.
    pub(super) fn shape_delta<'a>(&self, delta: &'a EncodedDelta) -> Cow<'a, EncodedDelta> {
        if !self.subagent_preview
            || !delta
                .changes
                .iter()
                .any(|(_, items)| has_subagent_card(items))
        {
            return Cow::Borrowed(delta);
        }
        Cow::Owned(EncodedDelta {
            full: delta.full,
            changes: delta
                .changes
                .iter()
                .map(|(ordinal, items)| (*ordinal, cut(items)))
                .collect(),
            len: delta.len,
        })
    }
}
