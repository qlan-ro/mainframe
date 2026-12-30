//! The text an Edit leaves is usually the text the next Edit of that file starts from.

use std::collections::HashMap;

use crate::chat::{ChatMessage, MessageContent, MessageContentNode};
use crate::shared_str::SharedStr;

/// The last text seen of each length: a miss only leaves a second copy.
#[derive(Default)]
pub struct SharedFileText(HashMap<usize, SharedStr>);

impl SharedFileText {
    pub fn share(&mut self, message: &mut ChatMessage) {
        for block in &mut message.content {
            if let MessageContent::Node(MessageContentNode::ToolResult {
                original_file,
                modified_file,
                ..
            }) = block
            {
                for text in [original_file, modified_file].into_iter().flatten() {
                    self.share_text(text);
                }
            }
        }
    }

    fn share_text(&mut self, text: &mut SharedStr) {
        let last = self.0.entry(text.len()).or_insert_with(|| text.clone());
        if *last == *text {
            *text = last.clone();
        } else {
            *last = text.clone();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn edit(original: &str, modified: &str) -> ChatMessage {
        serde_json::from_value(json!({
            "id": "m", "chatId": "c", "type": "tool_result", "timestamp": "",
            "content": [{
                "type": "tool_result", "toolUseId": "t", "content": "", "isError": false,
                "originalFile": original, "modifiedFile": modified
            }]
        }))
        .unwrap()
    }

    fn texts(message: &ChatMessage) -> [SharedStr; 2] {
        match &message.content[0] {
            MessageContent::Node(MessageContentNode::ToolResult {
                original_file: Some(original),
                modified_file: Some(modified),
                ..
            }) => [original.clone(), modified.clone()],
            other => panic!("not an edit: {other:?}"),
        }
    }

    #[test]
    fn an_edit_shares_the_text_the_one_before_left_and_nothing_else_changes() {
        let before = [
            edit("one", "two!"),
            edit("two!", "six"),
            edit("two?", "six"),
        ];
        let mut after = before.clone();
        let mut pool = SharedFileText::default();
        after.iter_mut().for_each(|message| pool.share(message));
        assert_eq!(after, before);
        let [first, second, third] = [0, 1, 2].map(|index| texts(&after[index]));
        assert!(first[1].ptr_eq(&second[0]));
        assert!(second[1].ptr_eq(&third[1]));
        assert_eq!(third[0], "two?");
    }
}
