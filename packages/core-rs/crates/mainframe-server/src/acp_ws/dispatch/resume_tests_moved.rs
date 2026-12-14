//! A resume whose chat moved to another adapter after `check_resume` passed
//! but before the resume claimed it, so the move found no claim to drop.

use super::*;

#[tokio::test]
async fn a_resume_whose_chat_moved_before_its_claim_is_refused_and_keeps_no_claim() {
    let ctx = AppCtx::test_ctx();
    let chat_id = ctx
        .core
        .db
        .call(|db| {
            let project = db.projects.create("/tmp/moved", None)?;
            let chat = db.chats.create(&mainframe_types::chat::NewChat {
                project_id: project.id,
                adapter_id: "codex".into(),
                ..Default::default()
            })?;
            Ok(chat.id)
        })
        .await
        .unwrap();
    let (_id, connection, mut rx) = ctx.chat.facade_hub.register("claude".into());

    start_resume(
        resume_request(7, &chat_id),
        &ctx,
        &connection,
        Arc::new(EmptyPort),
    );

    let frames = drain(&mut rx).await;
    assert_eq!(frames.len(), 1, "only the refusal: {frames:?}");
    assert_eq!(frames[0]["id"], json!(7));
    assert_eq!(frames[0]["error"]["code"], json!(-32002));
    assert_eq!(frames[0]["error"]["data"]["sessionId"], json!(chat_id));
    assert!(!connection.is_attached(&chat_id));
}
