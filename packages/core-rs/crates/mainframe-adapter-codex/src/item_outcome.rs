//! A command or file change's result as its Codex status says (#563):
//! `declined` means the user turned the approval down, so the call never ran.
//! It reads as refused, not failed, live and in history alike.
use mainframe_types::chat::{DiffHunk, MessageContent, MessageContentNode};

use crate::history::tool_result_block;

pub(crate) fn item_result_block(
    tool_use_id: &str,
    content: &str,
    status: &str,
    failed: bool,
    structured_patch: Option<Vec<DiffHunk>>,
) -> MessageContent {
    let declined = status == "declined";
    let mut block = tool_result_block(tool_use_id, content, failed || declined, structured_patch);
    if let MessageContent::Node(MessageContentNode::ToolResult { denied, .. }) = &mut block {
        *denied = declined;
    }
    block
}

#[cfg(test)]
mod tests {
    use super::*;

    fn outcome(status: &str, failed: bool) -> (bool, bool) {
        match item_result_block("t", "", status, failed, None) {
            MessageContent::Node(MessageContentNode::ToolResult {
                is_error, denied, ..
            }) => (is_error, denied),
            other => panic!("not a result: {other:?}"),
        }
    }

    #[test]
    fn declined_is_a_refusal_not_a_failure() {
        assert_eq!(outcome("declined", false), (true, true));
        assert_eq!(outcome("failed", true), (true, false));
        assert_eq!(outcome("completed", false), (false, false));
    }
}
