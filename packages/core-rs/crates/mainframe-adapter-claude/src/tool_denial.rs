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

/// How a refusal reads when nothing stamped it: the CLI's prompt rejection,
/// its rule and mode refusals, and Mainframe's own deny answer
/// (`session_prompt::denial_message`).
const DENIAL_PREFIXES: [&str; 5] = [
    "The user doesn't want to proceed with this tool use",
    "Permission to use ",
    "Permission for this ",
    "Claude requested permissions to use ",
    "User denied permission",
];

fn is_denial_kind(kind: Option<&str>) -> bool {
    kind.is_some_and(|kind| DENIAL_KINDS.contains(&kind))
}

/// Whether the result `tool_use_id` of `record` was refused. `results` is how
/// many tool results the record carries: the transcript's stamp is the
/// record's, so it names a call only when there is one.
pub(crate) fn is_denied(
    record: &Value,
    tool_use_id: &str,
    results: usize,
    is_error: bool,
    content: &str,
) -> bool {
    if let Some(meta) = record.get("tool_result_meta").and_then(Value::as_array) {
        let entry = meta
            .iter()
            .find(|entry| entry.get("id").and_then(Value::as_str) == Some(tool_use_id));
        if let Some(entry) = entry {
            return is_denial_kind(entry.get("non_execution_kind").and_then(Value::as_str));
        }
    }
    if let Some(kind) = record.get("toolDenialKind").and_then(Value::as_str) {
        return results == 1 && is_denial_kind(Some(kind));
    }
    is_error
        && DENIAL_PREFIXES
            .iter()
            .any(|prefix| content.starts_with(prefix))
}

#[cfg(test)]
#[path = "tool_denial_tests.rs"]
mod tests;
