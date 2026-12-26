use std::collections::VecDeque;

use mainframe_types::acp::content::ContentBlock;
use mainframe_types::acp::extensions::{
    HistoryMatch, HistoryMatchRole, HistorySearchResult, ItemMeta, MAINFRAME_META_NAMESPACE,
};
use mainframe_types::display::{DisplayMessage, DisplayMessageType};
use mainframe_types::message_markers::{TIME_UNKNOWN_KEY, is_agent_message, visible_message_text};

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

struct Needle {
    lower: String,
    /// In characters, as typed.
    length: usize,
}

/// The message a scanned item belongs to.
struct Place<'a> {
    message: &'a DisplayMessage,
    turn_id: Option<&'a String>,
    loaded: bool,
}

/// Filled from the newest message back, so what is over a limit is counted
/// and never made. Holds no message text, only the words cut from it.
#[derive(Default)]
struct Matches {
    total: usize,
    newest_first: Vec<HistoryMatch>,
    with_words: usize,
}

impl Matches {
    fn scan(&mut self, item: &EncodedItem, needle: &Needle, place: &Place<'_>) {
        let Some(text) = searchable_text(item) else {
            return;
        };
        let role = role_of(place.message, &text);
        let text = visible_message_text(&text);
        let (count, starts) = newest_starts(
            &text.to_lowercase(),
            &needle.lower,
            MAX_MATCHES - self.newest_first.len(),
        );
        self.total += count;
        let mut words = self.words(&text, &starts, needle, place).into_iter().rev();
        for occurrence in (count - starts.len()..count).rev() {
            let (snippet, snippet_at) = words.next().unzip();
            self.newest_first.push(HistoryMatch {
                container_id: place.message.id.clone(),
                item_id: item.id().to_string(),
                occurrence,
                role,
                timestamp: time_of(place.message),
                turn_id: place.turn_id.cloned(),
                snippet,
                snippet_at,
            });
        }
    }

    /// The words around the last of `starts`, as many as may still bring them.
    fn words(
        &mut self,
        text: &str,
        starts: &VecDeque<usize>,
        needle: &Needle,
        place: &Place<'_>,
    ) -> Vec<(String, usize)> {
        if place.loaded {
            return Vec::new();
        }
        let count = starts.len().min(MAX_SNIPPETS - self.with_words);
        self.with_words += count;
        let mut original = snippet::Origin::new(text);
        starts
            .iter()
            .skip(starts.len() - count)
            .map(|start| snippet::around(text, original.offset(*start), needle.length))
            .collect()
    }

    fn finish(mut self) -> HistorySearchResult {
        self.newest_first.reverse();
        HistorySearchResult {
            total: self.total,
            matches: self.newest_first,
            truncated: (self.total > MAX_MATCHES).then_some(true),
        }
    }
}

/// How often `needle` is in `text`, and where the last `limit` of them start.
fn newest_starts(text: &str, needle: &str, limit: usize) -> (usize, VecDeque<usize>) {
    let mut count = 0;
    let mut newest = VecDeque::new();
    for start in occurrences(text, needle) {
        count += 1;
        newest.push_back(start);
        if newest.len() > limit {
            newest.pop_front();
        }
    }
    (count, newest)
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
    let needle = Needle {
        lower: query.to_lowercase(),
        length: query.chars().count(),
    };
    let mut matches = Matches::default();
    for (index, message) in messages.iter().enumerate().rev() {
        if !matches!(
            message.r#type,
            DisplayMessageType::User | DisplayMessageType::Assistant
        ) {
            continue;
        }
        let place = Place {
            message,
            turn_id: turns.get(index),
            loaded: index >= loaded_from,
        };
        for item in encoder::encode_container(message, None).iter().rev() {
            matches.scan(item, &needle, &place);
        }
    }
    matches.finish()
}

fn role_of(message: &DisplayMessage, text: &str) -> HistoryMatchRole {
    if message.r#type == DisplayMessageType::User && !is_agent_message(text) {
        HistoryMatchRole::User
    } else {
        HistoryMatchRole::Assistant
    }
}

fn time_of(message: &DisplayMessage) -> Option<String> {
    let metadata = message.metadata.as_ref();
    let unknown = metadata.is_some_and(|metadata| metadata.contains_key(TIME_UNKNOWN_KEY));
    (!unknown && !message.timestamp.is_empty()).then(|| message.timestamp.clone())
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
