use super::*;

#[tokio::test]
async fn delete_result_ignores_a_vanished_file_and_reports_other_errors() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("vanished.md");
    fs::write(&file, "draft").await.unwrap();
    fs::remove_file(&file).await.unwrap();
    assert!(ignore_missing(fs::remove_file(&file).await).is_ok());
    assert!(matches!(
        ignore_missing(fs::remove_file(dir.path()).await),
        Err(SkillsError::Io(_))
    ));
}
