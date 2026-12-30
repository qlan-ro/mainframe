use super::{PAGE, Server, StatusCode};

pub(super) async fn verify_document(server: &Server, preview_id: &str, ticket: &str) {
    let base = server.base.trim_end_matches("/mcp");
    let path = format!("{base}/api/html-preview-document");
    let url = format!("{path}/{preview_id}?ticket={ticket}");
    let wrong = reqwest::get(format!("{path}/hp_other?ticket={ticket}"))
        .await
        .unwrap();
    assert_eq!(wrong.status(), StatusCode::NOT_FOUND);

    let document = reqwest::get(&url).await.unwrap();
    assert_eq!(document.status(), StatusCode::OK);
    let headers = document.headers();
    assert_eq!(headers["content-type"], "text/html; charset=utf-8");
    assert_eq!(headers["cache-control"], "no-store");
    assert_eq!(headers["referrer-policy"], "no-referrer");
    assert_eq!(headers["x-content-type-options"], "nosniff");
    assert_eq!(headers["cross-origin-resource-policy"], "cross-origin");
    let policy = headers["content-security-policy"].to_str().unwrap();
    for directive in [
        "sandbox allow-scripts",
        "default-src 'none'",
        "script-src 'unsafe-inline'",
        "style-src 'unsafe-inline'",
        "img-src data: blob:",
        "font-src data:",
        "connect-src 'none'",
        "frame-src 'none'",
        "form-action 'none'",
        "base-uri about:",
    ] {
        assert!(
            policy.split("; ").any(|part| part == directive),
            "missing {directive}"
        );
    }
    let carried = PAGE.replace('<', "\\u003c");
    assert!(document.text().await.unwrap().contains(&carried));
    assert_eq!(
        reqwest::get(url).await.unwrap().status(),
        StatusCode::NOT_FOUND
    );
}

use serde_json::Value;

impl Server {
    pub(super) async fn fetch_preview(
        &self,
        chat_id: &str,
        preview_id: &str,
        call: &str,
    ) -> (StatusCode, Value) {
        let url = format!(
            "{}/api/chats/{chat_id}/html-previews/{preview_id}?toolCallId={call}",
            self.base.trim_end_matches("/mcp")
        );
        let stored = reqwest::get(&url).await.unwrap();
        let res = reqwest::Client::new().post(url).send().await.unwrap();
        let status = res.status();
        assert_eq!(stored.status(), status, "both answer for the same page");
        if status == StatusCode::OK {
            assert_eq!(stored.headers()["cache-control"], "no-store");
            let stored: Value = stored.json().await.unwrap();
            assert_eq!(stored["data"]["html"], PAGE);
        }
        (status, res.json().await.unwrap_or(Value::Null))
    }
}
