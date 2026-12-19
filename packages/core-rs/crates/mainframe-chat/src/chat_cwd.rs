use mainframe_types::chat::Chat;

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
