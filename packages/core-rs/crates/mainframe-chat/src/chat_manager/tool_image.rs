use std::sync::Arc;

use super::{ChatManager, composed_chat};
use crate::segments::native_load::open_natives;
use mainframe_adapter_api::{AdapterError, AdapterSession};
use mainframe_types::chat::{ChatMessage, MessageContent, MessageContentNode};
use mainframe_types::content::ToolResultImage;
use mainframe_types::display::{DisplayContent, DisplayNode};

impl ChatManager {
    pub async fn get_tool_result_image(
        &self,
        chat_id: &str,
        tool_id: &str,
        index: usize,
    ) -> Option<ToolResultImage> {
        self.read_resume_snapshot(chat_id, |messages, _, _| {
            messages
                .iter()
                .find_map(|message| find_image(&message.content, tool_id, index).cloned())
        })
        .await
    }

    /// An image from a sub-agent's own transcript, which the parent's history
    /// does not hold.
    pub async fn get_subagent_tool_image(
        &self,
        chat_id: &str,
        agent_id: String,
        tool_id: &str,
        index: usize,
    ) -> Option<ToolResultImage> {
        let rows = self.subagent_rows(chat_id, agent_id).await.ok()?;
        find_result(&rows, tool_id, |images, _| images.get(index).cloned())
    }

    /// The full text of a sub-agent's tool result, for a page that sent a preview.
    pub async fn get_subagent_tool_result(
        &self,
        chat_id: &str,
        agent_id: String,
        tool_id: &str,
    ) -> Option<String> {
        let rows = self.subagent_rows(chat_id, agent_id).await.ok()?;
        find_result(&rows, tool_id, |_, content| Some(content.to_owned()))
    }

    /// A sub-agent's own messages, from whichever of the chat's sessions ran it.
    pub(super) async fn subagent_rows(
        &self,
        chat_id: &str,
        agent_id: String,
    ) -> Result<Arc<Vec<ChatMessage>>, AdapterError> {
        let mut refusal = None;
        for session in self.history_sessions(chat_id) {
            match session.load_subagent_history(agent_id.clone()).await {
                Ok(rows) => return Ok(rows),
                Err(error) => refusal = refusal.or(Some(error)),
            }
        }
        Err(refusal.unwrap_or(AdapterError::Unavailable(
            "The session’s history is unavailable",
        )))
    }

    /// A reader for each session the chat's segments ran on, the newest first.
    fn history_sessions(&self, chat_id: &str) -> Vec<Arc<dyn AdapterSession>> {
        let deps = self.shared.deps.as_ref();
        let Some((chat, layout)) = composed_chat(deps, chat_id) else {
            return self.history_session(chat_id).into_iter().collect();
        };
        let readers = open_natives(deps, &chat, &layout).readers;
        let newest_first = readers.into_iter().rev();
        newest_first.map(|(_, session)| session).collect()
    }
}

fn find_result<T>(
    rows: &[ChatMessage],
    tool_id: &str,
    pick: impl Fn(&[ToolResultImage], &str) -> Option<T>,
) -> Option<T> {
    rows.iter()
        .flat_map(|row| &row.content)
        .find_map(|block| match block {
            MessageContent::Node(MessageContentNode::ToolResult {
                tool_use_id,
                content,
                images,
                ..
            }) if tool_use_id == tool_id => pick(images, content),
            _ => None,
        })
}

fn find_image<'a>(
    content: &'a [DisplayContent],
    tool_id: &str,
    index: usize,
) -> Option<&'a ToolResultImage> {
    content.iter().find_map(|entry| match entry {
        DisplayContent::Node(DisplayNode::ToolCall { id, result, .. }) if id == tool_id => {
            result.as_ref()?.images.get(index)
        }
        DisplayContent::Node(DisplayNode::TaskGroup {
            agent_id, result, ..
        }) if agent_id == tool_id => result.as_ref()?.images.get(index),
        DisplayContent::Node(
            DisplayNode::ToolGroup { calls } | DisplayNode::TaskGroup { calls, .. },
        ) => find_image(calls, tool_id, index),
        DisplayContent::Node(DisplayNode::TaskProgress { items }) => items
            .iter()
            .find(|item| item.id == tool_id)?
            .result
            .as_ref()?
            .images
            .get(index),
        _ => None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn finds_the_requested_nested_tool_image_without_returning_other_results() {
        let content: Vec<DisplayContent> = serde_json::from_value(json!([
            {"type":"task_group","agentId":"agent","taskArgs":{},"calls":[
                {"type":"tool_group","calls":[
                    {"type":"tool_call","id":"tool_1","name":"Read","input":{},
                    "category":"default","result":{"content":"shot","isError":false,
                        "images":[{"mediaType":"image/png","data":"AAAA"},
                            {"mediaType":"image/jpeg","data":"BBBB"}]}}
                ]}
            ]}
        ]))
        .unwrap();
        assert_eq!(find_image(&content, "tool_1", 1).unwrap().data, "BBBB");
        assert!(find_image(&content, "tool_1", 2).is_none());
        assert!(find_image(&content, "another_tool", 0).is_none());
    }

    #[test]
    fn resolves_images_emitted_by_progress_tools() {
        let content = serde_json::from_value::<Vec<DisplayContent>>(json!([
            {"type":"task_progress","items":[
                {"id":"progress","name":"Read","input":{},"category":"progress",
                    "result":{"content":"shot","isError":false,
                        "images":[{"mediaType":"image/png","data":"CCCC"}]}}
            ]}
        ]))
        .unwrap();
        assert_eq!(find_image(&content, "progress", 0).unwrap().data, "CCCC");
        assert!(find_image(&content, "progress", 1).is_none());
        assert!(find_image(&content, "missing", 0).is_none());
    }
}
