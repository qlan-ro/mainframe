use super::*;

#[tokio::test]
async fn pins_english_messages_and_disables_prompts() {
    let dir = tempfile::tempdir().unwrap();
    // A shell alias prints only the variables under test, never the whole
    // environment, which may hold tokens.
    let out = exec_git(
        &[
            "-c",
            concat!(
                "alias.probe=!printf '%s|%s|%s' ",
                "\"$LC_ALL\" \"$GIT_TERMINAL_PROMPT\" \"${LANGUAGE-unset}\""
            ),
            "probe",
        ],
        &dir.path().to_string_lossy(),
        GitTimeout::Default,
    )
    .await
    .unwrap();
    assert_eq!(out, "en_US.UTF-8|0|unset");
}

#[tokio::test]
async fn missing_directory_is_reported_before_spawning() {
    let err = exec_git(&["status"], "/definitely/not/here", GitTimeout::Default)
        .await
        .unwrap_err();
    assert!(matches!(err, GitExecError::DirectoryNotAccessible { .. }));
}
