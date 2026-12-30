//! A failed turn in one line: the headline of the chat's own error row, for
//! places that show or store it outside the chat.

use mainframe_types::adapter::SessionResult;
use mainframe_types::chat_text::with_ellipsis;

use super::PUSH_BODY_MAX_LENGTH;

#[path = "failure_secrets.rs"]
mod failure_secrets;

const UNEXPLAINED: &str = "Session ended unexpectedly";
const PAUSE_REASON_MAX_CHARS: usize = 60;

/// Where raw output starts inside a line.
const RAW: [&str; 5] = ["{", "[{", "<!", "<html", "```"];
const TRACE: [&str; 4] = ["Traceback ", "thread '", "at ", "goroutine "];

/// What the chat's error row says about this result.
pub(super) fn error_text(data: &SessionResult) -> &str {
    let detail = data.result.as_deref().map(str::trim);
    detail.filter(|s| !s.is_empty()).unwrap_or(UNEXPLAINED)
}

fn headline(text: &str) -> Option<&str> {
    text.lines().map(str::trim).find(|line| !line.is_empty())
}

/// Safe to store and to show in the session list.
pub(crate) fn failure_reason(error: &str) -> String {
    let line = headline(error).unwrap_or_default();
    let raw = RAW.iter().filter_map(|start| line.find(start)).min();
    let line = line[..raw.unwrap_or(line.len())].trim_end_matches([' ', ':', '-', ',']);
    if line.is_empty() || TRACE.iter().any(|start| line.starts_with(start)) {
        return UNEXPLAINED.to_owned();
    }
    super::truncate_push_body(&failure_secrets::without_secrets(
        line,
        PUSH_BODY_MAX_LENGTH,
    ))
}

/// Why the queue waits, short enough for its row.
pub(super) fn pause_reason(data: &SessionResult) -> String {
    data.result
        .as_deref()
        .and_then(headline)
        .map(|line| failure_secrets::without_secrets(line, PAUSE_REASON_MAX_CHARS))
        .map_or("Error: Turn failed".to_owned(), cap_pause_reason)
}

fn cap_pause_reason(reason: String) -> String {
    if reason.chars().count() <= PAUSE_REASON_MAX_CHARS {
        return reason;
    }
    let end = reason
        .char_indices()
        .nth(PAUSE_REASON_MAX_CHARS - 1)
        .map_or(reason.len(), |(i, _)| i);
    let head = &reason[..end];
    let head = head
        .rfind(char::is_whitespace)
        .map_or(head, |i| &head[..i])
        .trim_end();
    with_ellipsis(head)
}

#[cfg(test)]
#[path = "failure_text_tests.rs"]
mod tests;
