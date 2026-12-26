//! A failed turn in one line: the headline of the chat's own error row, for
//! places that show or store it outside the chat.

use mainframe_types::adapter::SessionResult;
use mainframe_types::chat_text::with_ellipsis;
use std::borrow::Cow;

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
pub(super) fn failure_reason(error: &str) -> String {
    let line = headline(error).unwrap_or_default();
    let raw = RAW.iter().filter_map(|start| line.find(start)).min();
    let line = line[..raw.unwrap_or(line.len())].trim_end_matches([' ', ':', '-', ',']);
    if line.is_empty() || TRACE.iter().any(|start| line.starts_with(start)) {
        return UNEXPLAINED.to_owned();
    }
    super::truncate_push_body(&failure_secrets::without_secrets(line))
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

    #[test]
    fn a_named_header_loses_its_value_however_it_is_written() {
        for (error, reason) in [
            ("Bad x-api-key: V given", "Bad x-api-key: … given"),
            ("Bad x-api-key : V given", "Bad x-api-key : … given"),
            ("Bad x-api-key :V given", "Bad x-api-key :… given"),
            (
                "Bad X-Goog-Api-Key = V given",
                "Bad X-Goog-Api-Key = … given",
            ),
            ("ACME_API_KEY=V given", "ACME_API_KEY=… given"),
            ("Bad API key: V given", "Bad API key: … given"),
            ("x-auth-token: V given", "x-auth-token: … given"),
            (
                r#"Sent "x-api-key": "V" twice"#,
                r#"Sent "x-api-key": "…" twice"#,
            ),
            (
                r#"Sent \"x-api-key\" : \"V\" twice"#,
                r#"Sent \"x-api-key\" : \"…\" twice"#,
            ),
            ("password = 'first V' given", "password = '… given"),
            ("password='first V' given", "password=… given"),
            ("Authorization: V given", "Authorization: … given"),
            (
                "Authorization: Token V given",
                "Authorization: Token … given",
            ),
            (
                "Authorization : Bearer V given",
                "Authorization : Bearer … given",
            ),
            (
                "Authorization=Bearer V given",
                "Authorization=Bearer … given",
            ),
            ("authorization:Basic V given", "authorization:Basic … given"),
            (
                "proxy-authorization: Basic V given",
                "proxy-authorization: Basic … given",
            ),
            (
                r#"Authorization: Digest username="V", realm="a V", response="V" given"#,
                r#"Authorization: Digest …", given"#,
            ),
            ("Cookie: first=V; second=V given", "Cookie: …; given"),
            ("Invalid x-api-key", "Invalid x-api-key"),
            ("ACME_API_KEY is not set", "ACME_API_KEY is not set"),
            (
                "max_tokens: 4096 is too many",
                "max_tokens: 4096 is too many",
            ),
            ("Wrong password, try again", "Wrong password, try again"),
        ] {
            let error = error.replace('V', "example-key");
            assert_eq!(failure_reason(&error), reason, "{error}");
        }
    }
}
