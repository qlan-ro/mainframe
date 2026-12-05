use super::{StatusCode, get, spawn_test_server};

#[tokio::test]
async fn rejecting_identity_without_an_alternative_returns_not_acceptable() {
    let server = spawn_test_server(None).await;
    let (status, headers, _) = get(&server, "/health", Some("identity;q=0"), None).await;

    assert_eq!(status, StatusCode::NOT_ACCEPTABLE);
    assert!(
        headers
            .get_all(reqwest::header::VARY)
            .iter()
            .filter_map(|value| value.to_str().ok())
            .flat_map(|value| value.split(','))
            .any(|token| token.trim().eq_ignore_ascii_case("Accept-Encoding"))
    );
}
