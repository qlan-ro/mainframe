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
    SteeredTaskResult,
}

pub(crate) fn user_container(message: &DisplayMessage) -> Option<UserContainer> {
    use mainframe_types::{content::LeafContent, task_result::is_task_result};

    if message.r#type != DisplayMessageType::User {
        return None;
    }
    Some(if crate::encoder::is_hidden(message) {
        UserContainer::Queued
    } else if is_task_result(message.content.iter().map(|block| match block {
        DisplayContent::Leaf(LeafContent::Text { text, .. }) => Some(text.as_str()),
        _ => None,
    })) {
        if flag(message, "steered") {
            UserContainer::SteeredTaskResult
        } else {
            UserContainer::TaskResult
        }
    } else if flag(message, "steered") {
        UserContainer::Steered
    } else {
        UserContainer::Prompt
    })
}

/// A string the message's metadata holds under `key`.
fn meta_str<'a>(message: &'a DisplayMessage, key: &str) -> Option<&'a str> {
    message
        .metadata
        .as_ref()
        .and_then(|meta| meta.get(key))
        .and_then(serde_json::Value::as_str)
}

/// Whether `messages[index]` is the first reply to a hidden prompt (a
/// background task's notification): an assistant container that says what
/// woke the agent, in a provider turn no reply before it belongs to. System
/// and error containers and steered or queued prompts in between do not end
/// that provider turn. The CLI runs the reply as a turn of its own.
fn opens_hidden_turn(messages: &[DisplayMessage], index: usize) -> bool {
    use mainframe_types::transcript_presentation::{HIDDEN_PROMPT_EVENT_KEY, TURN_GROUP_KEY};

    let message = &messages[index];
    if message.r#type != DisplayMessageType::Assistant
        || meta_str(message, HIDDEN_PROMPT_EVENT_KEY).is_none()
    {
        return false;
    }
    let group = meta_str(message, TURN_GROUP_KEY);
    let before = messages[..index].iter().rev().find(|m| match m.r#type {
        DisplayMessageType::Assistant => true,
        DisplayMessageType::User => matches!(
            user_container(m),
            Some(UserContainer::Prompt | UserContainer::TaskResult)
        ),
        _ => false,
    });
    !before.is_some_and(|m| {
        m.r#type == DisplayMessageType::Assistant
            && group.is_some()
            && meta_str(m, TURN_GROUP_KEY) == group
    })
}

/// A visible prompt: what opens a round of a sub-agent's own transcript.
pub(crate) fn is_prompt(message: &DisplayMessage) -> bool {
    user_container(message) == Some(UserContainer::Prompt)
}

/// Whether `messages[index]` opens a turn: a visible prompt, a delivered task
/// result, or the first reply to a hidden prompt. Each starts a provider turn
/// of its own; a steered prompt and a queued one do not.
pub(crate) fn is_turn_start(messages: &[DisplayMessage], index: usize) -> bool {
    matches!(
        user_container(&messages[index]),
        Some(UserContainer::Prompt | UserContainer::TaskResult)
    ) || opens_hidden_turn(messages, index)
}
