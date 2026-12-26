use std::collections::VecDeque;

use mainframe_types::acp::content::ContentBlock;
use mainframe_types::acp::extensions::{
    HistoryMatch, HistorySearchResult, ItemMeta, MAINFRAME_META_NAMESPACE,
};
use mainframe_types::display::{DisplayMessage, DisplayMessageType};
use mainframe_types::message_markers::visible_prose_text;

use crate::{EncodedItem, encoder};

pub const MAX_MATCHES: usize = 2000;

pub fn search(messages: &[DisplayMessage], query: &str) -> HistorySearchResult {
    search_with(messages, query, false)
}

/// [`search`], naming each match's turn row when `turn_rows` (a connection
/// that opted into `turnRows`).
pub fn search_with(
    messages: &[DisplayMessage],
    query: &str,
    turn_rows: bool,
) -> HistorySearchResult {
    if query.is_empty() {
        return HistorySearchResult::default();
    }
    let turns = if turn_rows {
        turn_ids(messages)
    } else {
        Vec::new()
    };
    let needle = query.to_lowercase();
    let mut total = 0;
    let mut matches = VecDeque::new();
    for (index, message) in messages.iter().enumerate() {
        if !matches!(
            message.r#type,
            DisplayMessageType::User | DisplayMessageType::Assistant
        ) {
            continue;
        }
        for item in encoder::encode_container(message, None) {
            let Some(text) = searchable_text(&item) else {
                continue;
            };
            let text = visible_prose_text(&text).to_lowercase();
            let mut occurrence = 0;
            for (start, _) in text.char_indices() {
                if !text[start..].starts_with(&needle) {
                    continue;
                }
                total += 1;
                matches.push_back(HistoryMatch {
                    container_id: message.id.clone(),
                    item_id: item.id().to_string(),
                    occurrence,
                    turn_id: turns.get(index).cloned(),
                });
                occurrence += 1;
                if matches.len() > MAX_MATCHES {
                    matches.pop_front();
                }
            }
        }
    }
    HistorySearchResult {
        total,
        matches: matches.into(),
        truncated: (total > MAX_MATCHES).then_some(true),
    }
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
    Some(
        content
            .iter()
            .filter_map(|block| match block {
                ContentBlock::Text { text, .. } => Some(text.as_str()),
                _ => None,
            })
            .collect(),
    )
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
                    let text = visible_prose_text(&text);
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
