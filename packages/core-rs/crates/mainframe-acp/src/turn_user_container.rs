use mainframe_types::display::{DisplayContent, DisplayMessage, DisplayMessageType};

fn flag(message: &DisplayMessage, key: &str) -> bool {
    message
        .metadata
        .as_ref()
        .and_then(|meta| meta.get(key))
        .and_then(serde_json::Value::as_bool)
        == Some(true)
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum UserContainer {
    Prompt,
    Steered,
    Queued,
    TaskResult,
}

pub(crate) fn user_container(message: &DisplayMessage) -> Option<UserContainer> {
    use mainframe_types::{content::LeafContent, task_result::is_task_result};

    if message.r#type != DisplayMessageType::User {
        return None;
    }
    Some(if flag(message, "queued") {
        UserContainer::Queued
    } else if is_task_result(message.content.iter().map(|block| match block {
        DisplayContent::Leaf(LeafContent::Text { text, .. }) => Some(text.as_str()),
        _ => None,
    })) {
        UserContainer::TaskResult
    } else if flag(message, "steered") {
        UserContainer::Steered
    } else {
        UserContainer::Prompt
    })
}
