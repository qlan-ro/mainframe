//! A failed turn in one line: the headline of the chat's own error row, for
//! places that show or store it outside the chat.

use mainframe_types::adapter::SessionResult;
use mainframe_types::chat_text::with_ellipsis;
use std::borrow::Cow;

const UNEXPLAINED: &str = "Session ended unexpectedly";
const PAUSE_REASON_MAX_CHARS: usize = 60;

/// Where raw output starts inside a line.
const RAW: [&str; 5] = ["{", "[{", "<!", "<html", "```"];
const TRACE: [&str; 4] = ["Traceback ", "thread '", "at ", "goroutine "];

const SECRET_NAMES: [&str; 9] = [
    "bearer",
    "authorization",
    "api-key",
    "api_key",
    "apikey",
    "access_token",
    "password",
    "passwd",
    "secret",
];
const SECRET_PREFIXES: [&str; 14] = [
    "sk-",
    "sk_",
    "rk_",
    "ghp_",
    "gho_",
    "ghu_",
    "ghs_",
    "ghr_",
    "github_pat_",
    "glpat-",
    "xox",
    "AKIA",
    "AIza",
    "eyJ",
];
const SHORTEST_TOKEN: usize = 12;
/// Ids and model names are made of shorter runs.
const OPAQUE_RUN: usize = 20;

/// What the chat's error row says about this result.
pub(super) fn error_text(data: &SessionResult) -> &str {
    let detail = data.result.as_deref().map(str::trim);
    detail.filter(|s| !s.is_empty()).unwrap_or(UNEXPLAINED)
}

fn headline(text: &str) -> Option<&str> {
    text.lines().map(str::trim).find(|line| !line.is_empty())
}

/// Safe to store and to show in the session list.
pub(super) fn failure_reason(error: &str) -> String {
    let line = headline(error).unwrap_or_default();
    let raw = RAW.iter().filter_map(|start| line.find(start)).min();
    let line = line[..raw.unwrap_or(line.len())].trim_end_matches([' ', ':', '-', ',']);
    if line.is_empty() || TRACE.iter().any(|start| line.starts_with(start)) {
        return UNEXPLAINED.to_owned();
    }
    super::truncate_push_body(&without_secrets(line))
}

fn without_secrets(line: &str) -> String {
    let mut named = false;
    let words = line.split_whitespace().map(|word| {
        let bare = word.trim_matches(|c: char| !c.is_alphanumeric());
        let lower = bare.to_ascii_lowercase();
        let scheme = lower == "bearer" || (named && lower == "basic");
        let names = scheme || SECRET_NAMES.contains(&lower.as_str());
        let secret = named && !names;
        named = scheme || (names && word.ends_with([':', '=']));
        if secret || is_token(bare) {
            return Cow::Owned(word.replacen(bare, "\u{2026}", 1));
        }
        without_assigned_secret(word)
    });
    words.collect::<Vec<_>>().join(" ")
}

fn is_token(word: &str) -> bool {
    let opaque = |run: &str| {
        run.len() >= OPAQUE_RUN
            && run.contains(|c: char| c.is_ascii_digit())
            && run.contains(|c: char| c.is_ascii_alphabetic())
    };
    let known = word.len() >= SHORTEST_TOKEN && SECRET_PREFIXES.iter().any(|p| word.starts_with(p));
    known || word.split(|c: char| !c.is_ascii_alphanumeric()).any(opaque)
}

/// `key=value` keeps its name. An address loses its login and its query.
fn without_assigned_secret(word: &str) -> Cow<'_, str> {
    if let Some((scheme, rest)) = word.split_once("://") {
        let end = rest.find(['?', '#']).unwrap_or(rest.len());
        let host = rest[..end].find('/').unwrap_or(end);
        let start = rest[..host].rfind('@').map_or(0, |at| at + 1);
        return Cow::Owned(format!("{scheme}://{}", &rest[start..end]));
    }
    let assigned = word.split_once(['=', ':']).filter(|(name, value)| {
        let name = name.trim_matches(|c: char| !c.is_alphanumeric());
        let name = name.to_ascii_lowercase();
        !value.is_empty() && SECRET_NAMES.iter().any(|secret| name.ends_with(secret))
    });
    match assigned {
        Some((name, _)) => Cow::Owned(with_ellipsis(&word[..=name.len()])),
        None => Cow::Borrowed(word),
    }
}

/// Why the queue waits, short enough for its row.
pub(super) fn pause_reason(data: &SessionResult) -> Cow<'_, str> {
    data.result
        .as_deref()
        .and_then(headline)
        .map_or("Error: Turn failed".into(), cap_pause_reason)
}

fn cap_pause_reason(reason: &str) -> Cow<'_, str> {
    if reason.chars().count() <= PAUSE_REASON_MAX_CHARS {
        return Cow::Borrowed(reason);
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
    Cow::Owned(with_ellipsis(head))
}

#[cfg(test)]
mod tests {
    use super::failure_reason;

    #[test]
    fn a_reason_keeps_the_plain_words_and_nothing_raw_or_secret() {
        let long = "word ".repeat(60);
        for (error, reason) in [
            ("Usage limit reached", "Usage limit reached"),
            (
                "Can't reach OpenAI.\n\nOpenAI: raw text",
                "Can't reach OpenAI.",
            ),
            (
                "TypeError: x is undefined\n    at run (a.js:1:2)",
                "TypeError: x is undefined",
            ),
            (
                r#"API Error: 529 {"type":"error","error":{}}"#,
                "API Error: 529",
            ),
            (
                r#"{"type":"error","error":{}}"#,
                "Session ended unexpectedly",
            ),
            (
                "Traceback (most recent call last):\n  File",
                "Session ended unexpectedly",
            ),
            ("", "Session ended unexpectedly"),
            (
                "Incorrect API key provided: sk-abc123def456.",
                "Incorrect API key provided: \u{2026}.",
            ),
            (
                "Rejected (Authorization: Bearer abc.def)",
                "Rejected (Authorization: Bearer \u{2026})",
            ),
            (
                "Rejected authorization: Basic dXNlcjpwdw==",
                "Rejected authorization: Basic \u{2026}==",
            ),
            (
                "Bad header x-api-key:hunter2",
                "Bad header x-api-key:\u{2026}",
            ),
            (
                "Failed: 9f86d081884c7d659a2feaa0c55ad015",
                "Failed: \u{2026}",
            ),
            (
                "GET https://me:pw@api.example.com/v1?key=abc failed",
                "GET https://api.example.com/v1 failed",
            ),
            (
                "claude-opus-4-5-20251101 is not available",
                "claude-opus-4-5-20251101 is not available",
            ),
        ] {
            assert_eq!(failure_reason(error), reason, "{error}");
        }
        assert_eq!(failure_reason(&long).chars().count(), 200);
    }
}
