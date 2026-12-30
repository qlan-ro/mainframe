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

/// Git takes the index lock to save what a status read found out about files.
#[tokio::test]
async fn a_status_read_leaves_the_index_alone() {
    let dir = tempfile::tempdir().unwrap();
    let cwd = dir.path().to_string_lossy();
    let git = async |args: &[&str]| exec_git(args, &cwd, GitTimeout::Default).await.unwrap();
    let file = dir.path().join("a.txt");
    git(&["init", "-q"]).await;
    std::fs::write(&file, "a\n").unwrap();
    git(&["add", "a.txt"]).await;
    let touched = std::fs::File::options().write(true).open(&file).unwrap();
    touched.set_modified(std::time::UNIX_EPOCH).unwrap();
    let index = dir.path().join(".git/index");
    let before = std::fs::read(&index).unwrap();

    assert_eq!(git(&["status", "--porcelain"]).await, "A  a.txt\n");
    assert_eq!(std::fs::read(&index).unwrap(), before);
}
