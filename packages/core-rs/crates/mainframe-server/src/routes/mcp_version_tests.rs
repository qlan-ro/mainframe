use serde_json::json;

use super::{Server, StatusCode, rpc};

#[tokio::test]
async fn protocol_version_header_accepts_listed_or_missing_and_rejects_unlisted() {
    let server = Server::start().await;
    let (_, token) = server.caller().await;
    let ping = json!({ "jsonrpc": "2.0", "id": 1, "method": "ping" });
    let send = |version: Option<&str>| {
        let mut req = server.post(Some(&token));
        if let Some(version) = version {
            req = req.header("MCP-Protocol-Version", version);
        }
        req.json(&ping).send()
    };

    assert_eq!(
        send(Some("2025-11-25")).await.unwrap().status(),
        StatusCode::OK
    );
    assert_eq!(
        send(Some("1999-01-01")).await.unwrap().status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(send(None).await.unwrap().status(), StatusCode::OK);
}

#[tokio::test]
async fn initialize_with_an_unlisted_newer_version_negotiates_the_newest_supported() {
    let server = Server::start().await;
    let (_, token) = server.caller().await;
    let init = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize",
        "params": { "protocolVersion": "2026-07-28", "capabilities": {},
                    "clientInfo": { "name": "t", "version": "1" } } });
    let (status, body) = rpc(&server, &token, init).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["result"]["protocolVersion"], "2025-11-25");
}
