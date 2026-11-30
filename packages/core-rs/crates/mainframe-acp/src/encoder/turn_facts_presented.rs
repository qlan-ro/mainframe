//! Which presentation each visible part of an item carries: the desktop's
//! rule (`transcript-presentation.ts`, `mapPresentationSources`), ported so
//! the facts read the same parts the desktop does. An item whose sources do
//! not all land on a part carries none; a part takes its sources only when
//! they cover its text completely, in order and without overlap, in UTF-16
//! units; the part's presentation is then its first source's.

use mainframe_types::acp::content::ContentBlock;
use mainframe_types::transcript_presentation::{PresentationState, PresentationTiming};
use serde_json::{Map, Value};

use super::super::super::EncodedItem;
use super::Presented;

/// One source, mapped onto the item's parts.
struct Target<'a> {
    /// The part: a message's block index; 0 for a thought or a call.
    index: usize,
    /// The part's text and the source's range in it, for a text target.
    text: Option<(&'a str, Range)>,
    identity: (&'a str, u64),
    presentation: &'a Value,
}

#[derive(Clone, Copy)]
struct Range {
    start: usize,
    end: usize,
}

fn str_at<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key).and_then(Value::as_str)
}

/// Whether `offset` (UTF-16 units) falls between two characters of `text`.
fn boundary(text: &str, offset: usize) -> bool {
    if text.is_ascii() {
        return offset <= text.len();
    }
    let mut at = 0;
    for c in text.chars() {
        if at >= offset {
            break;
        }
        at += c.len_utf16();
    }
    at == offset
}

fn utf16_len(text: &str) -> usize {
    if text.is_ascii() {
        text.len()
    } else {
        text.chars().map(char::len_utf16).sum()
    }
}

/// A thought's text, as the desktop joins it: its text blocks in order.
fn joined(content: &[ContentBlock]) -> Option<String> {
    let mut texts = content.iter().filter_map(|block| match block {
        ContentBlock::Text { text, .. } => Some(text.as_str()),
        _ => None,
    });
    let first = texts.next()?;
    let mut out = first.to_string();
    texts.for_each(|text| out.push_str(text));
    Some(out)
}

/// Where `source` lands among the item's parts, or `None` when it lands on
/// none (the desktop then drops every source of the item).
fn target<'a>(
    item: &'a EncodedItem,
    thought: Option<&'a str>,
    source: &'a Value,
) -> Option<Target<'a>> {
    let location = source.get("target")?;
    let identity = (
        str_at(source, "sourceMessageId")?,
        source.get("sourceBlockIndex")?.as_u64()?,
    );
    let presentation = source.get("presentation")?;
    let block_index = location.get("contentBlockIndex")?.as_u64()? as usize;
    let kind = str_at(location, "type")?;
    let whole = |index: usize| Target {
        index,
        text: None,
        identity,
        presentation,
    };
    let content = match item {
        EncodedItem::ToolCall { .. } => {
            return (kind == "block" && block_index == 0).then(|| whole(0));
        }
        EncodedItem::Message { content, .. } | EncodedItem::Thought { content, .. } => content,
    };
    let block = content.get(block_index)?;
    if kind == "block" {
        let image = matches!(item, EncodedItem::Message { .. })
            && matches!(block, ContentBlock::Image { .. });
        return image.then(|| whole(block_index));
    }
    if kind != "text" {
        return None;
    }
    let ContentBlock::Text { text, .. } = block else {
        return None;
    };
    let range = text_range(location, text)?;
    let text = match thought {
        // A thought is one part: its text blocks joined, ranges shifted by
        // the text before the block.
        Some(joined) => {
            let prefix = utf16_before(&content[..block_index]);
            let shifted = Range {
                start: prefix + range.start,
                end: prefix + range.end,
            };
            whole(0).with_text(joined, shifted)
        }
        None => whole(block_index).with_text(text, range),
    };
    Some(text)
}

impl<'a> Target<'a> {
    fn with_text(self, text: &'a str, range: Range) -> Self {
        Self {
            text: Some((text, range)),
            ..self
        }
    }
}

/// A text target's range in `text`: non-empty, both ends between characters.
fn text_range(location: &Value, text: &str) -> Option<Range> {
    let at = |key: &str| location.get(key)?.as_u64().map(|value| value as usize);
    let range = Range {
        start: at("startUtf16")?,
        end: at("endUtf16")?,
    };
    let valid = boundary(text, range.start) && boundary(text, range.end) && range.end > range.start;
    valid.then_some(range)
}

/// UTF-16 units of the text blocks in `content`.
fn utf16_before(content: &[ContentBlock]) -> usize {
    content
        .iter()
        .map(|block| match block {
            ContentBlock::Text { text, .. } => utf16_len(text),
            _ => 0,
        })
        .sum()
}

/// Whether one part's targets, sorted by start, cover it: one whole-part
/// target, or text ranges from 0 to the text's end, each starting where the
/// last ended, each from a different source.
fn covered(targets: &[&Target<'_>]) -> bool {
    let Some((text, _)) = targets.first().and_then(|first| first.text) else {
        return targets.len() == 1;
    };
    let mut end = 0;
    for (position, target) in targets.iter().enumerate() {
        let Some((_, range)) = target.text else {
            return false;
        };
        let repeated = targets[..position]
            .iter()
            .any(|earlier| earlier.identity == target.identity);
        if range.start != end || repeated || !boundary(text, range.end) {
            return false;
        }
        end = range.end;
    }
    end == utf16_len(text)
}

fn presented(presentation: &Value) -> Option<Presented> {
    let state = match str_at(presentation, "state")? {
        "running" => PresentationState::Running,
        "completed" => PresentationState::Completed,
        "cancelled" => PresentationState::Cancelled,
        "failed" => PresentationState::Failed,
        "invalid" => PresentationState::Invalid,
        _ => PresentationState::Unknown,
    };
    let timing = presentation.get("timing").map(|timing| {
        let at = |key: &str| timing.get(key).and_then(Value::as_u64);
        PresentationTiming {
            started_at_ms: at("startedAtMs"),
            completed_at_ms: at("completedAtMs"),
            duration_ms: at("durationMs"),
        }
    });
    Some(Presented {
        provider: str_at(presentation, "provider")?.to_string(),
        turn_id: str_at(presentation, "turnId")?.to_string(),
        state,
        timing,
    })
}

/// Each part of `item` that carries a presentation, by part index (a
/// message's block index; 0 for a thought or a call).
pub(crate) fn parts(item: &EncodedItem, ns: &Map<String, Value>) -> Vec<(usize, Presented)> {
    let Some(sources) = ns
        .get("presentationSources")
        .and_then(|sources| sources.get("sources"))
        .and_then(Value::as_array)
        .filter(|sources| !sources.is_empty())
    else {
        return Vec::new();
    };
    let thought = match item {
        EncodedItem::Thought { content, .. } => joined(content),
        _ => None,
    };
    let thought_text = match item {
        EncodedItem::Thought { .. } => Some(thought.as_deref().unwrap_or("")),
        _ => None,
    };
    let Some(mut targets) = sources
        .iter()
        .map(|source| target(item, thought_text, source))
        .collect::<Option<Vec<Target<'_>>>>()
    else {
        return Vec::new();
    };
    // Stable, as the desktop's sort: equal starts keep their order.
    targets.sort_by_key(|target| {
        (
            target.index,
            target.text.map_or(0, |(_, range)| range.start),
        )
    });
    let mut out = Vec::new();
    let mut rest: &[Target<'_>] = &targets;
    while let Some(first) = rest.first() {
        let count = rest.iter().take_while(|t| t.index == first.index).count();
        let bucket: Vec<&Target<'_>> = rest[..count].iter().collect();
        if covered(&bucket)
            && let Some(presented) = presented(first.presentation)
        {
            out.push((first.index, presented));
        }
        rest = &rest[count..];
    }
    out
}
