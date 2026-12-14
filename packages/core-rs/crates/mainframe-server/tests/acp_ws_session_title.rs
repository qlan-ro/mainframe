//! `session/set_title` from any connection of the profile, attached or not.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use std::sync::Arc;
use std::time::Duration;

use mainframe_adapter_mock::MockCliAdapter;
use serde_json::{Value, json};
use support::facade::{activate, connect, read_until, request, spawn_facade_server};

fn is_info(frame: &Value) -> bool {
    frame["params"]["update"]["sessionUpdate"] == "session_info_update"
}

fn title(session: &str, title: &str) -> Value {
    json!({ "sessionId": session, "title": title })
}

#[tokio::test]
async fn a_title_set_from_an_unattached_connection_reaches_the_owner_and_the_list() {
    let facade = spawn_facade_server(Arc::new(MockCliAdapter::default())).await;
    let chat = facade.chat_id.clone();
    let (mut owner, init) = connect(&facade, json!({})).await;
    assert_eq!(init["capabilities"]["session"]["title"], json!({}));
    activate(&mut owner, &facade, &chat, 1).await;
    let (mut other, _) = connect(&facade, json!({})).await;

    let frame = json!({ "jsonrpc": "2.0", "id": 1, "method": "session/set_title",
        "params": title(&chat, "  Fixture \n  rename ") });
    other.send_json(&frame).await;
    let reply = tokio::time::timeout(Duration::from_secs(5), other.read_event())
        .await
        .unwrap();
    assert_eq!(
        reply["id"],
        json!(1),
        "an unattached caller gets only its reply: {reply}"
    );
    assert_eq!(reply["result"], json!({ "title": "Fixture rename" }));

    let info = read_until(&mut owner, is_info).await;
    assert_eq!(
        info["params"],
        json!({ "sessionId": chat,
            "update": { "sessionUpdate": "session_info_update", "title": "Fixture rename" } })
    );
    let listed = request(&mut other, 2, "session/list", json!({})).await;
    let sessions = listed["result"]["sessions"].as_array().unwrap();
    let entry = sessions.iter().find(|s| s["sessionId"] == chat).unwrap();
    assert_eq!(entry["title"], "Fixture rename");
}

#[tokio::test]
async fn the_renaming_owner_gets_the_update_before_its_reply_and_bad_titles_are_refused() {
    let facade = spawn_facade_server(Arc::new(MockCliAdapter::default())).await;
    let chat = facade.chat_id.clone();
    let foreign = facade
        .add_chat(&facade.project_id, "other-cli", false)
        .await;
    let (mut owner, _) = connect(&facade, json!({})).await;
    activate(&mut owner, &facade, &chat, 1).await;

    let mut info_first = false;
    let frame = json!({ "jsonrpc": "2.0", "id": 2, "method": "session/set_title",
        "params": title(&chat, "Owner title") });
    owner.send_json(&frame).await;
    let reply = read_until(&mut owner, |f| {
        info_first |= is_info(f) && f["params"]["update"]["title"] == "Owner title";
        f["id"] == 2
    })
    .await;
    assert_eq!(reply["result"]["title"], "Owner title");
    assert!(info_first, "the stored title goes out before the reply");

    let refusals = [
        ("an unknown session", title("missing", "x"), -32002),
        ("another profile's session", title(&foreign, "x"), -32002),
        ("a blank title", title(&chat, " \n\t "), -32602),
        ("no title", json!({ "sessionId": chat }), -32602),
    ];
    for (id, (name, params, code)) in (10..).zip(refusals) {
        let refused = request(&mut owner, id, "session/set_title", params.clone()).await;
        assert_eq!(refused["error"]["code"], json!(code), "{name}: {refused}");
        if code == -32002 {
            assert_eq!(refused["error"]["data"]["sessionId"], params["sessionId"]);
        }
    }
    let listed = request(&mut owner, 20, "session/list", json!({})).await;
    assert_eq!(listed["result"]["sessions"][0]["title"], "Owner title");
}
