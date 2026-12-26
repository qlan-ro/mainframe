use std::collections::VecDeque;
use std::rc::Rc;

use mainframe_types::acp::content::ContentBlock;
use mainframe_types::acp::extensions::{
    HistoryMatch, HistorySearchResult, ItemMeta, MAINFRAME_META_NAMESPACE,
};
use mainframe_types::display::{DisplayMessage, DisplayMessageType};
use mainframe_types::message_markers::visible_message_text;

use crate::history_window::find_item;
use crate::{EncodedItem, encoder};

#[path = "history_search/snippet.rs"]
mod snippet;

pub const MAX_MATCHES: usize = 2000;
/// Only the newest matches bring their words, so a one-letter query stays small.
const MAX_SNIPPETS: usize = 500;

/// What a connection wants of a search, and what it already has.
#[derive(Default)]
pub struct SearchOptions<'a> {
    /// Name each match's turn row (a connection that opted into `turnRows`).
    pub turn_rows: bool,
    /// The oldest item the connection has loaded. Matches before it bring
    /// their words.
    pub floor: Option<&'a str>,
}

/// A match, and where its words are when the connection has not loaded them.
type Found = (HistoryMatch, Option<(Rc<str>, usize)>);

/// The message a scanned item belongs to.
struct Place<'a> {
    container_id: &'a str,
    turn_id: Option<&'a String>,
    loaded: bool,
}

#[derive(Default)]
struct Matches {
    total: usize,
    newest: VecDeque<Found>,
}

impl Matches {
    fn scan(&mut self, item: &EncodedItem, needle: &str, place: &Place<'_>) {
        let Some(text) = searchable_text(item) else {
            return;
        };
        let text: Rc<str> = visible_message_text(&text).into();
        let mut original = snippet::Origin::new(&text);
        for (occurrence, start) in occurrences(&text.to_lowercase(), needle).enumerate() {
            let found = HistoryMatch {
                container_id: place.container_id.to_string(),
                item_id: item.id().to_string(),
                occurrence,
                turn_id: place.turn_id.cloned(),
                snippet: None,
            };
            let words = (!place.loaded).then(|| (Rc::clone(&text), original.offset(start)));
            self.push((found, words));
        }
    }

    fn push(&mut self, found: Found) {
        self.total += 1;
        self.newest.push_back(found);
        if self.newest.len() > MAX_MATCHES {
            self.newest.pop_front();
        }
    }

    fn finish(mut self, query: &str) -> HistorySearchResult {
        let words = |(found, at): &mut Found| {
            let (text, start) = at.take()?;
            found.snippet = Some(snippet::around(&text, start, query.chars().count()));
            Some(())
        };
        let unloaded = self.newest.iter_mut().rev().filter_map(words);
        unloaded.take(MAX_SNIPPETS).for_each(drop);
        HistorySearchResult {
            total: self.total,
            matches: self.newest.into_iter().map(|(found, _)| found).collect(),
            truncated: (self.total > MAX_MATCHES).then_some(true),
        }
    }
}

pub fn search(messages: &[DisplayMessage], query: &str) -> HistorySearchResult {
    search_with(messages, query, &SearchOptions::default())
}

pub fn search_with(
    messages: &[DisplayMessage],
    query: &str,
    options: &SearchOptions<'_>,
) -> HistorySearchResult {
    if query.is_empty() {
        return HistorySearchResult::default();
    }
    let turns = if options.turn_rows {
        turn_ids(messages)
    } else {
        Vec::new()
    };
    let loaded_from = options
        .floor
        .and_then(|floor| find_item(messages, floor))
        .unwrap_or(0);
    let needle = query.to_lowercase();
    let mut matches = Matches::default();
    for (index, message) in messages.iter().enumerate() {
        if !matches!(
            message.r#type,
            DisplayMessageType::User | DisplayMessageType::Assistant
        ) {
            continue;
        }
        let place = Place {
            container_id: &message.id,
            turn_id: turns.get(index),
            loaded: index >= loaded_from,
        };
        for item in encoder::encode_container(message, None) {
            matches.scan(&item, &needle, &place);
        }
    }
    matches.finish(query)
}

/// Where `needle` starts in `text`, overlaps included.
fn occurrences<'a>(text: &'a str, needle: &'a str) -> impl Iterator<Item = usize> + 'a {
    text.char_indices()
        .map(|(start, _)| start)
        .filter(move |start| text[*start..].starts_with(needle))
}

/// Each container's turn row id.
fn turn_ids(messages: &[DisplayMessage]) -> Vec<String> {
    let mut ids = vec![String::new(); messages.len()];
    for span in encoder::turns::turn_spans(messages) {
        let id = format!("turn:{}", messages[span.start].id);
        for slot in &mut ids[span] {
            slot.clone_from(&id);
        }
    }
    ids
}

fn searchable_text(item: &EncodedItem) -> Option<String> {
    let EncodedItem::Message { content, meta, .. } = item else {
        return None;
    };
    let meta: ItemMeta = meta
        .as_ref()
        .and_then(|m| m.get(MAINFRAME_META_NAMESPACE))
        .and_then(|m| serde_json::from_value(m.clone()).ok())
        .unwrap_or_default();
    if meta.parent_tool_call_id.is_some() || meta.kind.is_some() || meta.provider_switch.is_some() {
        return None;
    }
    let blocks: Vec<&str> = content
        .iter()
        .filter_map(|block| match block {
            ContentBlock::Text { text, .. } => Some(text.as_str()),
            _ => None,
        })
        .collect();
    Some(blocks.join("\n"))
}

#[derive(Default, serde::Serialize, serde::Deserialize)]
pub struct ConversationIndex(Vec<(bool, String)>);

impl ConversationIndex {
    pub fn build(messages: &[DisplayMessage]) -> Self {
        let mut entries = Vec::new();
        for message in messages {
            let from_user = match message.r#type {
                DisplayMessageType::User => true,
                DisplayMessageType::Assistant => false,
                _ => continue,
            };
            for item in encoder::encode_container(message, None) {
                if let Some(text) = searchable_text(&item) {
                    let text = visible_message_text(&text);
                    if !text.is_empty() {
                        entries.push((from_user, text));
                    }
                }
            }
        }
        Self(entries)
    }

    pub fn latest(&self, query: &str) -> Option<(&'static str, String)> {
        if query.is_empty() {
            return None;
        }
        let needle = query.to_lowercase();
        self.0.iter().rev().find_map(|(user, text)| {
            let at = text.to_lowercase().rfind(&needle)?;
            let offset = text
                .chars()
                .scan(0, |bytes, ch| {
                    *bytes += ch.to_lowercase().map(char::len_utf8).sum::<usize>();
                    Some(*bytes)
                })
                .take_while(|end| *end <= at)
                .count();
            let start = offset.saturating_sub(48);
            let snippet: String = text.chars().skip(start).take(152).collect();
            let role = if *user { "user" } else { "assistant" };
            Some((
                role,
                snippet.split_whitespace().collect::<Vec<_>>().join(" "),
            ))
        })
    }
}
#[cfg(test)]
#[path = "history_search/tests.rs"]
mod tests;
