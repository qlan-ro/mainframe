//! Leaving an explicit effort to the model's default over ACP, and the
//! Ultracode lock that keeps the effort at `xhigh`.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use serde_json::{Value, json};

use crate::acp_ws_session_config::{
    OPUS, current, join, mock_server, new_session, set, update_where, values,
};

#[tokio::test]
async fn use_default_clears_an_explicit_effort_for_every_peer() {
    let facade = mock_server().await;
    let (mut a, session, _) = new_session(&facade).await;
    let (mut b, _) = join(&facade, &session).await;
    set(&mut a, 2, &session, "model", json!(OPUS)).await;
    set(&mut a, 3, &session, "fast", json!(true)).await;
    let (_, reply) = set(&mut a, 4, &session, "effort", json!("xhigh")).await;
    let explicit = reply["result"]["configOptions"].clone();
    assert_eq!(current(&explicit, "effort"), "xhigh");

    let (_, reply) = set(&mut b, 2, &session, "effort", json!("default")).await;
    let reset = reply["result"]["configOptions"].clone();
    assert!(reset.is_array(), "{reply}");
    assert_eq!(current(&reset, "effort"), "medium", "the model's default");
    assert_eq!(
        values(&reset, "effort"),
        ["default", "low", "medium", "high", "xhigh", "max"]
    );
    assert_eq!(current(&reset, "fast"), true);
    assert_eq!(current(&reset, "model"), OPUS);
    assert_eq!(update_where(&mut a, &session, |o| *o == reset).await, reset);

    let url = facade.server.http_url(&format!("/api/chats/{session}"));
    let record: Value = reqwest::get(url).await.unwrap().json().await.unwrap();
    assert_eq!(record["data"]["effort"], Value::Null, "{record}");
    assert_eq!(record["data"]["fast"], true, "{record}");
}

#[tokio::test]
async fn ultracode_keeps_the_effort_at_xhigh() {
    let facade = mock_server().await;
    let (mut ws, session, _) = new_session(&facade).await;
    set(&mut ws, 2, &session, "model", json!(OPUS)).await;
    let (_, reply) = set(&mut ws, 3, &session, "ultracode", json!(true)).await;
    let locked = reply["result"]["configOptions"].clone();
    assert_eq!(values(&locked, "effort"), ["xhigh"]);
    assert_eq!(current(&locked, "effort"), "xhigh");
    let (_, refused) = set(&mut ws, 4, &session, "effort", json!("default")).await;
    assert_eq!(refused["error"]["code"], -32602, "{refused}");
}
