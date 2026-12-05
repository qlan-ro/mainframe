//! Live turn stamps (#467): what a revision re-sends so a client holds the
//! stamps a full encoding gives, without re-encoding whole turns.
//!
//! `LiveTurns` keeps, per chat, what the stamp reads of each container
//! (`Fact`s), the stamps last sent, and the turn boundaries. A revision
//! re-encodes only its changed containers, re-reads the stamps of the turns
//! they sit in from the kept facts, and re-sends an unchanged container only
//! when its stamp moved: prose that stops being the answer once a step
//! follows it, say. When the boundaries move (a prompt arrives, a container
//! goes), the turns either side are re-read too: closing a turn changes which
//! of its prose is the answer, and a turn's id is its first container's.
//!
//! It also keeps the transcript's task-card index. When a card's task
//! appears or changes (its call settles after the result arrived, say), the
//! turns holding that task's results are re-read, wherever they sit.

use std::collections::{BTreeMap, BTreeSet};
use std::ops::Range;

use mainframe_types::acp::extensions::TurnItemMeta;
use mainframe_types::display::{DisplayMessage, StreamingLeafKind};

use super::cards::{CardIndex, Cards, TaskCards, cards_in, index};
use super::turn_facts::Kind;
use super::{
    Contribution, EncodedItem, Fact, Rounds, contribution, fact, is_delegated, stamp, stamp_of,
    stamps,
};
use crate::encoder::{encode_container, is_queued};
use crate::turn_window::{is_lead_marker, is_prompt, is_turn_start};

/// One chat's live stamp state: what the clients were last sent.
#[derive(Debug, Default)]
pub struct LiveTurns {
    facts: Vec<Vec<Fact>>,
    contributions: Vec<Contribution>,
    sent: Vec<Vec<TurnItemMeta>>,
    prompts: BTreeSet<usize>,
    /// The containers that open a round (`Rounds`).
    rounds: BTreeSet<usize>,
    leads: Vec<bool>,
    /// Each container's task cards, and their index.
    cards: Vec<Cards>,
    index: CardIndex,
}

impl LiveTurns {
    /// The state after sending `containers`, a full stamped encoding of
    /// `messages` (`encode_containers`).
    pub fn seeded(messages: &[DisplayMessage], containers: &[Vec<EncodedItem>]) -> Self {
        Self {
            facts: containers
                .iter()
                .map(|items| items.iter().map(fact).collect())
                .collect(),
            contributions: containers.iter().map(|items| contribution(items)).collect(),
            sent: containers
                .iter()
                .map(|items| items.iter().filter_map(stamp_of).collect())
                .collect(),
            prompts: (0..messages.len())
                .filter(|&i| is_turn_start(messages, i))
                .collect(),
            rounds: (0..messages.len())
                .filter(|&i| is_prompt(&messages[i]))
                .collect(),
            leads: messages.iter().map(is_lead_marker).collect(),
            cards: Vec::new(),
            index: CardIndex::new(),
        }
        .with_cards(messages)
    }

    fn with_cards(mut self, messages: &[DisplayMessage]) -> Self {
        self.cards = messages.iter().map(cards_in).collect();
        self.index = index(&self.cards);
        self
    }

    /// Re-index the cards, and return the containers holding results of
    /// the tasks whose card changed.
    fn reindex(&mut self) -> Vec<usize> {
        let fresh = index(&self.cards);
        let moved: BTreeSet<&String> = fresh
            .iter()
            .filter(|(task, call)| self.index.get(*task) != Some(*call))
            .map(|(task, _)| task)
            .chain(self.index.keys().filter(|task| !fresh.contains_key(*task)))
            .collect();
        let holders = self
            .contributions
            .iter()
            .enumerate()
            .filter(|(_, contribution)| match &contribution.kind {
                Kind::Prompt { task_results } => task_results.iter().any(|t| moved.contains(t)),
                _ => false,
            })
            .map(|(ordinal, _)| ordinal)
            .collect();
        self.index = fresh;
        holders
    }

    /// Every container of the turns holding `ordinals`, and of the turn
    /// before each, from `containers` (a full stamped encoding): what to send
    /// when this state was only just seeded and the client's is unknown.
    pub fn touched(
        &self,
        containers: &[Vec<EncodedItem>],
        ordinals: impl IntoIterator<Item = usize>,
    ) -> Vec<(usize, Vec<EncodedItem>)> {
        let mut spans = Vec::new();
        for ordinal in ordinals.into_iter().filter(|&o| o < self.len()) {
            let span = self.span_of(ordinal);
            if span.start > 0 {
                spans.push(self.span_of(span.start - 1));
            }
            spans.push(span);
        }
        let ordinals: BTreeSet<usize> = spans.into_iter().flatten().collect();
        ordinals
            .into_iter()
            .map(|o| (o, containers[o].clone()))
            .collect()
    }

    /// Apply a revision of `messages` whose `changed` ordinals hold new
    /// content (new ordinals included), and return every container to send,
    /// stamped, ascending by ordinal. `streaming` lands on the last
    /// non-queued container, as `encode_containers`.
    pub fn apply(
        &mut self,
        messages: &[DisplayMessage],
        changed: impl IntoIterator<Item = usize>,
        streaming: Option<StreamingLeafKind>,
    ) -> Vec<(usize, Vec<EncodedItem>)> {
        let len = messages.len();
        let tail = messages.iter().rposition(|m| !is_queued(m));
        let encode = |ordinal: usize| {
            encode_container(
                &messages[ordinal],
                streaming.filter(|_| Some(ordinal) == tail),
            )
        };
        let mut moved = len < self.len();
        self.facts.resize_with(len, Vec::new);
        self.contributions.resize_with(len, Contribution::default);
        self.sent.resize_with(len, Vec::new);
        self.leads.resize(len, false);
        let mut recard = len < self.cards.len();
        self.cards.resize_with(len, Vec::new);
        drop(self.prompts.split_off(&len));
        drop(self.rounds.split_off(&len));
        let mut fresh: BTreeMap<usize, Vec<EncodedItem>> = BTreeMap::new();
        for ordinal in changed.into_iter().filter(|&o| o < len) {
            let items = encode(ordinal);
            let (bounds, cards) = self.learn(messages, ordinal, &items);
            moved |= bounds;
            recard |= cards;
            fresh.insert(ordinal, items);
        }
        let holders = if recard { self.reindex() } else { Vec::new() };
        let anchors: Vec<usize> = fresh.keys().copied().chain(holders).collect();
        let delegated = is_delegated(messages);
        let mut out = Vec::new();
        for span in self.spans_to_read(anchors, moved) {
            let span_stamps = stamps(
                messages,
                span.clone(),
                &self.facts[span.clone()],
                &self.contributions[span.clone()],
                &TaskCards::Kept(&self.index),
                delegated.then(|| Rounds::at(&self.rounds, span.end)),
            );
            for (ordinal, container_stamps) in span.zip(span_stamps) {
                let items = match fresh.remove(&ordinal) {
                    Some(items) => items,
                    None if self.sent[ordinal] == container_stamps => continue,
                    // Unchanged but restamped: encoded afresh, so a streaming
                    // flag it no longer holds does not come back.
                    None => encode(ordinal),
                };
                out.push((ordinal, stamped(items, &container_stamps)));
                self.sent[ordinal] = container_stamps;
            }
        }
        out
    }

    /// Keep what the stamps read of container `ordinal` of `messages`, now
    /// encoded as `items`; say whether its turn boundaries or its task cards
    /// changed.
    fn learn(
        &mut self,
        messages: &[DisplayMessage],
        ordinal: usize,
        items: &[EncodedItem],
    ) -> (bool, bool) {
        let message = &messages[ordinal];
        let (prompt, lead) = (is_turn_start(messages, ordinal), is_lead_marker(message));
        let moved = prompt != self.prompts.contains(&ordinal) || lead != self.leads[ordinal];
        if prompt {
            self.prompts.insert(ordinal);
        } else {
            self.prompts.remove(&ordinal);
        }
        if is_prompt(message) {
            self.rounds.insert(ordinal);
        } else {
            self.rounds.remove(&ordinal);
        }
        self.leads[ordinal] = lead;
        self.facts[ordinal] = items.iter().map(fact).collect();
        self.contributions[ordinal] = contribution(items);
        let cards = cards_in(message);
        let recard = cards != self.cards[ordinal];
        self.cards[ordinal] = cards;
        (moved, recard)
    }

    /// The id of the transcript's last turn, `messages` being what this
    /// state last applied.
    pub fn last_turn_id(&self, messages: &[DisplayMessage]) -> Option<String> {
        let last = self.len().checked_sub(1)?;
        let first = messages.get(self.span_of(last).start)?;
        Some(format!("turn:{}", first.id))
    }

    fn len(&self) -> usize {
        self.facts.len()
    }

    /// The turns whose stamps a revision touching `ordinals` can change.
    fn spans_to_read(
        &self,
        ordinals: impl IntoIterator<Item = usize>,
        moved: bool,
    ) -> Vec<Range<usize>> {
        let mut spans: BTreeMap<usize, Range<usize>> = BTreeMap::new();
        let mut add = |span: Range<usize>| {
            spans.insert(span.start, span);
        };
        let len = self.len();
        let mut anchors: Vec<usize> = ordinals.into_iter().collect();
        if moved && len > 0 {
            anchors.push(len - 1);
        }
        for ordinal in anchors {
            let span = self.span_of(ordinal);
            if moved {
                if span.start > 0 {
                    add(self.span_of(span.start - 1));
                }
                if span.end < len {
                    add(self.span_of(span.end));
                }
            }
            add(span);
        }
        spans.into_values().collect()
    }

    /// The first container of the turn whose prompt is at `prompt`: the
    /// prompt, led by the markers just before it (`turn_spans`' rule).
    fn first_of(&self, prompt: usize) -> usize {
        let mut first = prompt;
        while first > 0 && !self.prompts.contains(&(first - 1)) && self.leads[first - 1] {
            first -= 1;
        }
        first
    }

    /// The turn holding `ordinal`, as `turn_spans` would cut it.
    fn span_of(&self, ordinal: usize) -> Range<usize> {
        let next = self.prompts.range(ordinal..).next().copied();
        let owner = match next {
            Some(prompt) if self.first_of(prompt) <= ordinal => Some(prompt),
            _ => self.prompts.range(..=ordinal).next_back().copied(),
        };
        let start = owner.map_or(0, |prompt| self.first_of(prompt));
        let after = owner.map_or(0, |prompt| prompt + 1);
        let end = self
            .prompts
            .range(after..)
            .next()
            .map_or(self.len(), |&prompt| self.first_of(prompt));
        start..end
    }
}

fn stamped(mut items: Vec<EncodedItem>, stamps: &[TurnItemMeta]) -> Vec<EncodedItem> {
    for (item, turn) in items.iter_mut().zip(stamps) {
        stamp(item, turn.clone());
    }
    items
}

#[cfg(test)]
#[path = "turns_live_tests.rs"]
mod tests;
