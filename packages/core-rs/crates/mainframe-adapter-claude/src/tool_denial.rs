//! Which tool results a Claude user record says were refused, not failed
//! (#563). The CLI stamps the reason a call never ran: the live stream as
//! `tool_result_meta[].non_execution_kind`, the saved transcript as the
//! record's `toolDenialKind`. `interrupted` and `cancelled` are aborts, not
//! refusals. Transcripts written before the stamp fall back to the CLI's own
//! refusal wording on an error result.
use serde_json::Value;

/// The kinds the CLI counts as a refusal: at the prompt, by a rule or mode,
/// or by auto mode's classifier.
const DENIAL_KINDS: [&str; 5] = [
    "user-rejected",
    "permission-rule",
    "automode-blocked",
    "automode-unavailable",
    "automode-parsing-error",
];

/// The CLI's refusals that open with a fixed clause, each spelled up to where
/// its filled-in part (a reason, a feedback note) begins: the prompt's
/// rejections and the action, command and tool-use refusals.
const REFUSAL_OPENINGS: [&str; 8] = [
    "The user doesn't want to proceed with this tool use.",
    "The user doesn't want to take this action right now.",
    "Permission for this action has been denied. Reason: ",
    "Permission for this action was denied by the Claude Code auto mode classifier. Reason: ",
    "Permission for this command was denied by a built-in Claude Code safety check",
    "Permission for this tool use was denied. It requires approval, and this session has no approval surface",
    "Permission for this tool use was denied. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file).",
    "Permission for this tool use was denied: it requires interactive approval",
];

/// What the CLI writes right after "has been denied" in a tool refusal:
/// nothing, the sentence's end, an explanation, the rule, or the mode.
const DENIED_CLAUSE_ENDS: [&str; 5] = [
    ".",
    ": ",
    " by your rule ",
    " because Claude Code is running in don't ask mode.",
    " \u{2014} ",
];

/// Whether `rest` (what follows a tool name) closes as a tool refusal: a hook's
/// "denied by …", or "has been denied" and one of its fixed clause ends,
/// optionally after "with <command or input>".
fn closes_as_tool_refusal(rest: &str) -> bool {
    let closes = |tail: &str| {
        tail.is_empty()
            || DENIED_CLAUSE_ENDS
                .iter()
                .any(|clause| tail.starts_with(clause))
    };
    if rest.starts_with("denied by ") {
        return true;
    }
    if let Some(tail) = rest.strip_prefix("has been denied") {
        return closes(tail);
    }
    rest.starts_with("with ")
        && rest
            .match_indices(" has been denied")
            .any(|(at, matched)| closes(&rest[at + matched.len()..]))
}

/// Whether an unstamped error reads as one of the CLI's refusal templates, or
/// as Mainframe's own deny answer (`session_prompt::denial_message`). Each
/// template's fixed clauses must all be there, around its variable part (a
/// tool, a command, a rule), so an ordinary failure that merely shares an
/// opening or the word "denied" is no refusal.
fn reads_as_refusal(content: &str) -> bool {
    let first = content.lines().next().unwrap_or_default();
    content == "User denied permission"
        || REFUSAL_OPENINGS
            .iter()
            .any(|opening| first.starts_with(opening))
        || first
            .strip_prefix("Permission to use ")
            .and_then(|named| named.split_once(' '))
            .is_some_and(|(_tool, rest)| closes_as_tool_refusal(rest))
        || (first.starts_with("Claude requested permissions to use ")
            && first.ends_with(", but you haven't granted it yet."))
}

fn is_denial_kind(kind: Option<&str>) -> bool {
    kind.is_some_and(|kind| DENIAL_KINDS.contains(&kind))
}

fn non_execution_kind<'a>(record: &'a Value, tool_use_id: &str, results: usize) -> Option<&'a str> {
    if let Some(entry) = record["tool_result_meta"].as_array().and_then(|meta| {
        meta.iter()
            .find(|entry| entry["id"].as_str() == Some(tool_use_id))
    }) {
        return Some(entry["non_execution_kind"].as_str().unwrap_or_default());
    }
    record["toolDenialKind"]
        .as_str()
        .map(|kind| if results == 1 { kind } else { "" })
}

pub(crate) fn is_denied(
    record: &Value,
    tool_use_id: &str,
    results: usize,
    is_error: bool,
    content: &str,
) -> bool {
    non_execution_kind(record, tool_use_id, results).map_or_else(
        || is_error && reads_as_refusal(content),
        |kind| is_denial_kind(Some(kind)),
    )
}

pub(crate) fn is_interruption_marker(content: &str) -> bool {
    matches!(
        content.trim(),
        "[Request interrupted by user]"
            | "[Request interrupted by user for tool use]"
            | "Interrupted by user"
    )
}

pub(crate) fn interruption_text(content: &Value) -> Option<&str> {
    content.as_str().or_else(|| {
        let [part] = content.as_array()?.as_slice() else {
            return None;
        };
        (part["type"] == "text")
            .then(|| part["text"].as_str())
            .flatten()
    })
}

pub(crate) fn is_interrupted(
    record: &Value,
    tool_use_id: &str,
    results: usize,
    is_error: bool,
    content: &Value,
) -> bool {
    non_execution_kind(record, tool_use_id, results).map_or_else(
        || is_error && interruption_text(content).is_some_and(is_interruption_marker),
        |kind| matches!(kind, "interrupted" | "cancelled"),
    )
}

#[cfg(test)]
#[path = "tool_denial_tests.rs"]
mod tests;
