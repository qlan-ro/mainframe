use super::*;
use axum::response::IntoResponse as _;

#[tokio::test]
async fn unreadable_text_is_a_server_error() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("binary.dat"), [0xff]).unwrap();
    let base = dir.path().to_str().unwrap();
    let err = read_working(&OwnFiles::default(), base, "binary.dat")
        .await
        .unwrap_err();
    assert_eq!(
        err.into_response().status(),
        StatusCode::INTERNAL_SERVER_ERROR
    );
    assert_eq!(
        read_working(&OwnFiles::default(), base, "missing")
            .await
            .unwrap(),
        None
    );
}

#[tokio::test]
async fn folder_without_history_has_an_empty_baseline() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().to_str().unwrap();
    let git = mainframe_git::GitService::for_project(path);
    let baseline = read_baseline(&git, "2099-01-01T00:00:00Z", "file.txt", "test-chat").await;
    assert_eq!(baseline.unwrap(), "");

    let init = std::process::Command::new("git")
        .args(["init", "-q", path])
        .status()
        .unwrap();
    assert!(init.success());
    let baseline = read_baseline(&git, "2099-01-01T00:00:00Z", "file.txt", "test-chat").await;
    assert_eq!(baseline.unwrap(), "");
}

#[tokio::test]
async fn git_failure_is_a_server_error() {
    let dir = tempfile::tempdir().unwrap();
    let missing = dir.path().join("gone");
    let git = mainframe_git::GitService::for_project(missing.to_str().unwrap());
    let result = read_baseline(&git, "2099-01-01T00:00:00Z", "file.txt", "test-chat").await;
    assert_eq!(
        result.unwrap_err().into_response().status(),
        StatusCode::INTERNAL_SERVER_ERROR
    );
}
