use mainframe_types::chat::Chat;

use mainframe_services::workspace::worktree::is_directory_present;

/// `chat`'s additional input folders absent on this worker, in order.
#[must_use]
pub fn missing_input_folders(chat: &Chat) -> Vec<String> {
    chat.input_folders
        .iter()
        .flatten()
        .filter(|folder| !is_directory_present(folder))
        .cloned()
        .collect()
}

/// The refusal for a turn whose additional folders are missing; never falls back.
#[must_use]
pub fn missing_inputs_error(chat: &Chat) -> Option<mainframe_adapter_api::AdapterError> {
    let missing = missing_input_folders(chat);
    (!missing.is_empty()).then(|| {
        mainframe_adapter_api::AdapterError::DeliveryRejected(format!(
            "This session's additional folders are missing on this worker: {}. Reconnect them or start a new session without them.",
            missing.join(", ")
        ))
    })
}

pub fn chat_cwd(chat: &Chat, project_path: Option<String>) -> Option<String> {
    chat.directory_override()
        .map(str::to_owned)
        .or(project_path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_the_chat_directory_before_the_project_default() {
        let project = Some("/project".to_owned());
        let mut chat = Chat::default();
        assert_eq!(chat_cwd(&chat, None), None);
        assert_eq!(chat_cwd(&chat, project.clone()), project);
        chat.bound_project_path = Some("/original".into());
        assert_eq!(chat_cwd(&chat, project.clone()), chat.bound_project_path);
        chat.scratch_path = Some("/scratch".into());
        assert_eq!(chat_cwd(&chat, None), chat.scratch_path);
        assert_eq!(chat_cwd(&chat, project.clone()), chat.scratch_path);
        chat.worktree_path = Some("/wt".into());
        assert_eq!(chat_cwd(&chat, project), chat.worktree_path);
    }
}
