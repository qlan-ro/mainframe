use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::stopped::StoppedBy;

use crate::ctx::AppCtx;
use crate::routes::route_test_support::{RouteClient, create_project, new_chat};

#[tokio::test]
async fn wait_for_me_turns_the_automatic_continue_off_and_on() {
    let client = RouteClient::start(AppCtx::test_ctx()).await;
    let project = create_project(&client.ctx, "default").await;
    let stopped_by = |waits_for_you| {
        Some(StoppedBy::Limit {
            resets_at: Some(i64::MAX),
            waits_for_you,
        })
    };
    let patch = ChatPatch {
        stopped_by: Some(stopped_by(false)),
        ..Default::default()
    };
    // Straight to storage, so the daemon has it as after a restart.
    let stored = client.ctx.core.db.call(move |db| {
        let chat = db.chats.create(&new_chat(&project.id))?;
        db.chats.update(&chat.id, &patch)?;
        Ok(chat)
    });
    let chat = stored.await.unwrap();

    let route = format!("POST /api/chats/{}/wait-for-me", chat.id);
    for wait in [true, false] {
        client
            .data(&route, serde_json::json!({ "wait": wait }))
            .await;
        let stored = client.ctx.chat.chat_manager.get_chat(&chat.id).unwrap();
        assert_eq!(stored.stopped_by, stopped_by(wait));
    }
    let refusal = format!("{route} | {{}} | Invalid request body");
    client.assert_refused(400, &refusal).await;
}

#[tokio::test]
async fn continue_leaves_a_chat_nothing_stopped_alone() {
    let (client, _, chat) = RouteClient::with_chat().await;
    let route = format!("POST /api/chats/{}/continue", chat.id);
    client.data(&route, "").await;
    let messages = client.ctx.chat.chat_manager.get_messages(&chat.id).await;
    assert!(messages.is_empty());
    let (status, _) = client.send(&route, r#"{"adapterId":"../x"}"#).await;
    assert_eq!(status, 400);
}
