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

/// How a refusal opens when nothing stamped it: whole sentences of the CLI's
/// prompt rejection and its action, command and tool-use refusals.
const DENIAL_OPENINGS: [&str; 5] = [
    "The user doesn't want to proceed with this tool use.",
    "Permission for this action has been denied",
    "Permission for this action was denied by ",
    "Permission for this command was denied by ",
    "Permission for this tool use was denied",
];

/// Whether an unstamped error reads as one of the CLI's refusal templates, or
/// as Mainframe's own deny answer (`session_prompt::denial_message`). A
/// template's variable part (a tool, a command, a rule) sits between a fixed
/// opening and a fixed denial clause on its first line, so an ordinary
/// failure that merely opens the same way is no refusal.
fn reads_as_refusal(content: &str) -> bool {
    let first = content.lines().next().unwrap_or_default();
    content == "User denied permission"
        || DENIAL_OPENINGS
            .iter()
            .any(|opening| first.starts_with(opening))
        || (first.starts_with("Permission to use ")
            && (first.contains(" has been denied") || first.contains(" denied by ")))
        || (first.starts_with("Claude requested permissions to use ")
            && first.ends_with(", but you haven't granted it yet."))
}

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
    is_error && reads_as_refusal(content)
}

#[cfg(test)]
#[path = "tool_denial_tests.rs"]
mod tests;
