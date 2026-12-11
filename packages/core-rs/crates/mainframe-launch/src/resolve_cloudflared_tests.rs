use super::*;

#[tokio::test]
async fn returns_the_first_path_entry_holding_cloudflared_or_none() {
    let cases = [
        (
            "found",
            "/usr/bin:/opt/homebrew/bin:/sbin",
            Some("/opt/homebrew/bin/cloudflared"),
        ),
        ("missing", "/usr/bin:/bin", None),
        (
            "earlier entry wins",
            "/opt/a:/opt/b",
            Some("/opt/a/cloudflared"),
        ),
        // A probed empty segment would yield the bare name `cloudflared`.
        (
            "empty segments skipped",
            ":/usr/bin::/opt/homebrew/bin",
            Some("/opt/homebrew/bin/cloudflared"),
        ),
    ];
    for (name, path, expected) in cases {
        let is_executable: IsExecutableFn = Arc::new(|candidate: String| {
            let found = !candidate.starts_with("/usr/") && !candidate.starts_with("/bin/");
            Box::pin(async move { found })
        });
        let result = resolve_cloudflared_path(ResolveCloudflaredDeps {
            path: Some(path.to_string()),
            platform: Some("darwin".to_string()),
            is_executable: Some(is_executable),
        })
        .await;
        assert_eq!(result.as_deref(), expected, "{name}");
    }
}
