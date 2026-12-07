use super::*;
use axum::response::IntoResponse as _;

#[tokio::test]
async fn unreadable_text_is_a_server_error() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("binary.dat"), [0xff]).unwrap();
    let base = dir.path().to_str().unwrap();
    let err = read_working(base, "binary.dat").await.unwrap_err();
    assert_eq!(
        err.into_response().status(),
        StatusCode::INTERNAL_SERVER_ERROR
    );
    assert_eq!(read_working(base, "missing").await.unwrap(), None);
}

#[tokio::test]
async fn git_failure_is_a_server_error() {
    let dir = tempfile::tempdir().unwrap();
    let git = mainframe_git::GitService::for_project(dir.path().to_str().unwrap());
    let result = read_baseline(&git, "2099-01-01T00:00:00Z", "file.txt", "test-chat").await;
    assert_eq!(
        result.unwrap_err().into_response().status(),
        StatusCode::INTERNAL_SERVER_ERROR
    );
}
