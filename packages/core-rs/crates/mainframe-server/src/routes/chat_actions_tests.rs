//! What a client can do to one existing chat, over the mounted app and the
//! real `ChatManager`.

use mainframe_types::chat_patch::ChatPatch;
use serde_json::{Value, json};

use super::route_test_support::{RouteClient, new_chat};
use crate::chat_test_support::StubAdapter;

#[tokio::test]
async fn queue_actions_on_a_message_that_is_gone_say_so() {
    let (client, _, chat) = RouteClient::with_chat().await;
    let queue = format!("/api/chats/{}/queue", chat.id);

    let edit = format!("PATCH {queue}/gone");
    let edited = client.send(&edit, r#"{"content":"replacement"}"#).await;
    assert_eq!(edited.0, 409);
    assert_eq!(edited.1, json!({ "code": "queued_message_gone" }));
    let cancelled = client.data(&format!("DELETE {queue}/gone"), "").await;
    assert_eq!(
        cancelled,
        json!({ "cancelled": false, "reason": "not_found" })
    );
    let send_now = format!("POST {queue}/send-now");
    let sent = client.send(&send_now, r#"{"messageId":"gone"}"#).await;
    assert_eq!(sent.0, 409);
}

#[tokio::test]
async fn a_fresh_chat_takes_auto_mode_and_has_one_segment_and_no_context_report() {
    let (client, _, chat) = RouteClient::with_chat().await;
    let chat = format!("/api/chats/{}", chat.id);

    let config = format!("PATCH {chat}/config");
    let configured = client.data(&config, r#"{"permissionMode":"auto"}"#).await;
    assert_eq!(configured["permissionMode"], "auto");

    let segments = client.data(&format!("GET {chat}/segments"), "").await;
    assert_eq!(segments.as_array().unwrap().len(), 1);
    assert_eq!(segments[0]["kind"], "initial");
    assert_eq!(segments[0]["adapterId"], "claude");
    assert!(segments[0]["closedAt"].is_null());

    let breakdown = client
        .data(&format!("GET {chat}/context-breakdown"), "")
        .await;
    assert_eq!(breakdown, Value::Null);
}

#[tokio::test]
async fn provider_actions_the_chat_cannot_take_name_the_reason() {
    let (client, _, chat) = RouteClient::with_chat().await;
    let registry = &client.ctx.core.adapter_registry;
    registry.register(StubAdapter::new("codex", false));
    registry.seed_static_snapshots();
    let switch = format!(
        r#"POST /api/chats/{}/switch-provider | {{"adapterId":"codex"}} | codex isn't installed"#,
        chat.id
    );
    client.assert_refused(422, &switch).await;

    let project = chat.project_id;
    let resumable = client.ctx.core.db.call(move |db| {
        let chat = db.chats.create(&new_chat(&project))?;
        let session = ChatPatch {
            vendor_session_id: Some("thread-1".into()),
            ..Default::default()
        };
        db.chats.update(&chat.id, &session)?;
        Ok(chat.id)
    });
    let unarchive = format!(
        "POST /api/chats/{}/native-session/unarchive | | This chat has no provider session to unarchive
        POST /api/chats/{}/native-session/unarchive | | this adapter cannot unarchive a session",
        chat.id,
        resumable.await.unwrap()
    );
    client.assert_refused(409, &unarchive).await;
}

#[tokio::test]
async fn an_imported_session_is_saved_as_a_chat() {
    let (client, project, _) = RouteClient::with_chat().await;
    let import = format!("POST /api/projects/{}/external-sessions/import", project.id);
    let session = r#"{"sessionId":"abc-123","adapterId":"claude"}"#;
    let chat = client.data(&import, session).await;
    let saved = format!("GET /api/chats/{}", chat["id"].as_str().unwrap());
    assert_eq!(client.data(&saved, "").await["id"], chat["id"]);
}

#[tokio::test]
async fn a_failed_chat_lookup_is_a_500_for_workflow_agent_files() {
    let (client, _, chat) = RouteClient::with_chat().await;
    let drop_chats = client.ctx.core.db.call(|db| {
        db.connection().execute_batch("DROP TABLE chats")?;
        Ok(())
    });
    drop_chats.await.unwrap();
    let files = format!(
        "GET /api/chats/{}/workflow-runs/wf_run/agents/agent",
        chat.id
    );
    client
        .assert_refused(500, &format!("{files} | | Internal server error"))
        .await;
}
