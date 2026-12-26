use std::time::Duration;

use serde_json::{Value, json};

use super::tests::chat_with_history;
use crate::acp_ws::dispatch::handle_inbound;

/// The client can't show the words of a message it has not loaded, and
/// doesn't need them again for one it has.
#[tokio::test]
async fn only_matches_before_the_loaded_window_bring_their_words() {
    let (folder, ctx, chat) = chat_with_history().await;
    let (_, conn, mut rx) = ctx.chat.facade_hub.register("claude".into());
    conn.mark_negotiated();
    conn.mark_windowed_history_opted_in();
    let daemon = mainframe_acp::DaemonInfo {
        version: "test".into(),
        heartbeat_interval_ms: 15000,
        scratch_root: None,
    };
    let mut replies = Vec::new();
    for (id, method, params) in [
        (
            1,
            "session/resume",
            json!({"sessionId":chat,"cwd":folder.path(),"replayFrom":{"type":"start"},
                "_meta":{"_mainframe.dev":{"window":{}}}}),
        ),
        (
            2,
            "_mainframe.dev/history_search",
            json!({"sessionId":chat,"query":"message 9"}),
        ),
    ] {
        let text = json!({"jsonrpc":"2.0","id":id,"method":method,"params":params}).to_string();
        assert!(handle_inbound(&text, &daemon, &ctx, &conn).await.is_none());
        let reply = tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                let frame: Value = serde_json::from_str(&rx.recv().await.unwrap()).unwrap();
                if frame["id"] == json!(id) {
                    return frame;
                }
            }
        })
        .await
        .unwrap();
        replies.push(reply);
    }
    let history = &replies[0]["result"]["_meta"]["_mainframe.dev"]["history"];
    assert_eq!(history["hasMore"], true, "{}", replies[0]);
    let matches = replies[1]["result"]["matches"].as_array().unwrap();
    assert_eq!(matches.len(), 11);
    assert_eq!(matches[0]["snippet"], "message 9");
    for loaded in &matches[1..] {
        assert!(loaded.get("snippet").is_none(), "{loaded}");
    }
}
