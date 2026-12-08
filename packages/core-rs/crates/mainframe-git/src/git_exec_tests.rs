use super::*;

#[tokio::test]
async fn pins_english_messages_and_disables_prompts() {
    let dir = tempfile::tempdir().unwrap();
    // A shell alias prints the environment git hands its children.
    let env = exec_git(
        &["-c", "alias.dumpenv=!env", "dumpenv"],
        &dir.path().to_string_lossy(),
        GitTimeout::Default,
    )
    .await
    .unwrap();
    let vars: Vec<&str> = env.lines().collect();
    assert!(vars.contains(&"LC_ALL=en_US.UTF-8"), "{env}");
    assert!(vars.contains(&"GIT_TERMINAL_PROMPT=0"), "{env}");
    assert!(!vars.iter().any(|v| v.starts_with("LANGUAGE=")), "{env}");
}

#[tokio::test]
async fn missing_directory_is_reported_before_spawning() {
    let err = exec_git(&["status"], "/definitely/not/here", GitTimeout::Default)
        .await
        .unwrap_err();
    assert!(matches!(err, GitExecError::DirectoryNotAccessible { .. }));
}
