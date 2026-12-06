use super::*;

#[tokio::test]
async fn maximum_offset_returns_an_empty_page() {
    let dir = tempfile::tempdir().unwrap();
    let page = list_external_sessions(
        dir.path().to_str().unwrap(),
        &[],
        Some(ExternalSessionListOpts {
            offset: Some(i64::MAX),
            limit: Some(2),
        }),
        &ExternalSessionCache::default(),
    )
    .await;
    assert!(page.sessions.is_empty());
    assert_eq!(page.next_offset, None);
}
