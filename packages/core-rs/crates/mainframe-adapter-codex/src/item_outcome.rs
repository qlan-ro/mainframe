//! A command or file change's result as its Codex status says (#563):
//! `declined` means the user turned the approval down, so the call never ran.
//! It reads as refused, not failed, live and in history alike, and says it
//! never ran instead of passing on the item's "OK" and proposed patch.
use mainframe_types::chat::{DiffHunk, MessageContent, MessageContentNode};

use crate::history::tool_result_block;

/// What a declined call's result says: it never ran, whatever Codex put in
/// the item's output.
pub(crate) const DECLINED: &str = "The user declined this, so it never ran.";

pub(crate) fn item_result_block(
    tool_use_id: &str,
    content: &str,
    status: &str,
    failed: bool,
    structured_patch: Option<Vec<DiffHunk>>,
) -> MessageContent {
    let declined = status == "declined";
    // A declined patch still lists the change it proposed: it is no result.
    let (content, structured_patch) = if declined {
        (DECLINED, None)
    } else {
        (content, structured_patch)
    };
    let mut block = tool_result_block(tool_use_id, content, failed || declined, structured_patch);
    if let MessageContent::Node(MessageContentNode::ToolResult { denied, .. }) = &mut block {
        *denied = declined;
    }
    block
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn declined_is_a_refusal_that_never_ran_not_a_failure() {
        let hunk = DiffHunk {
            old_start: 1,
            old_lines: 1,
            new_start: 1,
            new_lines: 1,
            lines: vec!["-a".into(), "+b".into()],
        };
        for (status, failed, expected) in [
            ("declined", false, (true, true, DECLINED, false)),
            ("failed", true, (true, false, "OK", true)),
            ("completed", false, (false, false, "OK", true)),
        ] {
            let block = item_result_block("t", "OK", status, failed, Some(vec![hunk.clone()]));
            let MessageContent::Node(MessageContentNode::ToolResult {
                is_error,
                denied,
                content,
                structured_patch,
                ..
            }) = block
            else {
                panic!("not a result: {block:?}");
            };
            let seen = (is_error, denied, &*content, structured_patch.is_some());
            assert_eq!(seen, expected, "{status}");
        }
    }
}
