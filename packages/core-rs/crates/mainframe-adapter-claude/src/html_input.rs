//! Reads an HTML document out of a tool call's input while the CLI still streams that
//! input as JSON fragments (`input_json_delta`). A fragment can end anywhere, so the
//! reader keeps its place inside a string, an escape or a surrogate pair.

use mainframe_adapter_api::adapter::HtmlStreamEvent;
use mainframe_types::html_preview::is_html_render_tool;
use serde_json::Value;

#[derive(Debug)]
pub(crate) struct HtmlInput {
    tool_call_id: String,
    /// `None` for `html_render`, whose input is always a document.
    path: Option<String>,
    path_read: bool,
    body_key: &'static str,
    unsent: String,
    started: bool,
    json: StringReader,
}

impl HtmlInput {
    /// A reader for `block`, or `None` when the call never carries a document.
    fn for_block(block: &Value) -> Option<Self> {
        let field = |key| block.get(key).and_then(Value::as_str);
        if field("type") != Some("tool_use") {
            return None;
        }
        let name = field("name")?;
        let writes_file = name == "Write";
        if !writes_file && !is_html_render_tool(name) {
            return None;
        }
        Some(Self {
            tool_call_id: field("id")?.to_string(),
            path: writes_file.then(String::new),
            path_read: false,
            body_key: if writes_file { "content" } else { "html" },
            unsent: String::new(),
            started: false,
            json: StringReader::default(),
        })
    }

    /// Whether the call turned out to write some other kind of file.
    fn is_other_file(&self) -> bool {
        self.path_read && !self.path.as_deref().is_some_and(is_html_path)
    }

    fn push(&mut self, fragment: &str) -> Vec<HtmlStreamEvent> {
        for ch in fragment.chars() {
            match self.json.push(ch) {
                Some(Piece::Char(ch)) if self.json.key == self.body_key => self.unsent.push(ch),
                Some(Piece::Char(ch)) if self.json.key == "file_path" => {
                    if let Some(path) = &mut self.path {
                        path.push(ch);
                    }
                }
                Some(Piece::End) if self.json.key == "file_path" => self.path_read = true,
                _ => {}
            }
        }
        self.drain()
    }

    fn finish(self) -> Option<HtmlStreamEvent> {
        self.started.then_some(HtmlStreamEvent::Finished)
    }

    fn drain(&mut self) -> Vec<HtmlStreamEvent> {
        let known = self.path.is_none() || self.path_read;
        if !known || self.is_other_file() || self.unsent.is_empty() {
            return Vec::new();
        }
        let mut events = Vec::new();
        if !self.started {
            self.started = true;
            events.push(HtmlStreamEvent::Started {
                tool_call_id: self.tool_call_id.clone(),
                title: self.path.as_deref().map(file_name),
            });
        }
        events.push(HtmlStreamEvent::Appended(std::mem::take(&mut self.unsent)));
        events
    }
}

/// Advances `slot`, the tool call being read, by one stream event.
pub(crate) fn observe(slot: &mut Option<HtmlInput>, event: &Value) -> Vec<HtmlStreamEvent> {
    match event.get("type").and_then(Value::as_str) {
        Some("content_block_start") => {
            *slot = event.get("content_block").and_then(HtmlInput::for_block);
            Vec::new()
        }
        Some("content_block_delta") => {
            let fragment = event
                .get("delta")
                .and_then(|delta| delta.get("partial_json"))
                .and_then(Value::as_str);
            let (Some(input), Some(fragment)) = (slot.as_mut(), fragment) else {
                return Vec::new();
            };
            let events = input.push(fragment);
            if input.is_other_file() {
                *slot = None;
            }
            events
        }
        Some("content_block_stop" | "message_start") => slot
            .take()
            .and_then(HtmlInput::finish)
            .into_iter()
            .collect(),
        _ => Vec::new(),
    }
}

fn is_html_path(path: &str) -> bool {
    std::path::Path::new(path)
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("html") || ext.eq_ignore_ascii_case("htm"))
}

fn file_name(path: &str) -> String {
    path.rsplit('/').next().unwrap_or(path).to_string()
}

enum Piece {
    Char(char),
    End,
}

#[derive(Debug, Default)]
enum Escape {
    #[default]
    None,
    Started,
    Unicode(String),
}

/// Yields the characters of each string value of one JSON object, naming its key.
#[derive(Debug, Default)]
struct StringReader {
    key: String,
    depth: u32,
    in_value: bool,
    in_string: bool,
    escape: Escape,
    high_surrogate: Option<u32>,
}

impl StringReader {
    fn push(&mut self, ch: char) -> Option<Piece> {
        if self.in_string {
            return self.push_in_string(ch);
        }
        match ch {
            '"' => {
                self.in_string = true;
                if self.depth == 1 && !self.in_value {
                    self.key.clear();
                }
            }
            '{' | '[' => self.depth += 1,
            '}' | ']' => self.depth = self.depth.saturating_sub(1),
            ':' if self.depth == 1 => self.in_value = true,
            ',' if self.depth == 1 => self.in_value = false,
            _ => {}
        }
        None
    }

    fn push_in_string(&mut self, ch: char) -> Option<Piece> {
        match std::mem::take(&mut self.escape) {
            Escape::Unicode(mut digits) => {
                digits.push(ch);
                if digits.len() < 4 {
                    self.escape = Escape::Unicode(digits);
                    return None;
                }
                let decoded = self.decode_unicode(&digits)?;
                self.emit(decoded)
            }
            Escape::Started => match ch {
                'u' => {
                    self.escape = Escape::Unicode(String::new());
                    None
                }
                'n' => self.emit('\n'),
                't' => self.emit('\t'),
                'r' => self.emit('\r'),
                'b' => self.emit('\u{8}'),
                'f' => self.emit('\u{c}'),
                other => self.emit(other),
            },
            Escape::None => match ch {
                '\\' => {
                    self.escape = Escape::Started;
                    None
                }
                '"' => {
                    self.in_string = false;
                    (self.depth == 1 && self.in_value).then_some(Piece::End)
                }
                other => self.emit(other),
            },
        }
    }

    fn decode_unicode(&mut self, digits: &str) -> Option<char> {
        let unit = u32::from_str_radix(digits, 16).unwrap_or(0xFFFD);
        if (0xD800..0xDC00).contains(&unit) {
            self.high_surrogate = Some(unit);
            return None;
        }
        let code = match self.high_surrogate.take() {
            Some(high) if (0xDC00..0xE000).contains(&unit) => {
                0x10000 + ((high - 0xD800) << 10) + (unit - 0xDC00)
            }
            _ => unit,
        };
        Some(char::from_u32(code).unwrap_or(char::REPLACEMENT_CHARACTER))
    }

    fn emit(&mut self, ch: char) -> Option<Piece> {
        if self.depth != 1 {
            return None;
        }
        if self.in_value {
            return Some(Piece::Char(ch));
        }
        self.key.push(ch);
        None
    }
}

#[cfg(test)]
#[path = "html_input_tests.rs"]
mod tests;
