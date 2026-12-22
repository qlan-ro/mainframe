//! A resume whose chat changed after `check_resume` passed but before the
//! resume claimed it, so the change found no claim to drop.

use super::*;

enum Change {
    Moved,
    Deleted,
    StoreFailed,
}

#[tokio::test]
async fn a_resume_whose_chat_moved_before_its_claim_is_refused_and_keeps_no_claim() {
    check_resume_refusal(Change::Moved, -32002).await;
}

#[tokio::test]
async fn a_resume_deleted_before_its_claim_is_refused_and_keeps_no_claim() {
    check_resume_refusal(Change::Deleted, -32002).await;
}

#[tokio::test]
async fn a_resume_whose_recheck_cannot_read_the_store_fails_and_keeps_no_claim() {
    check_resume_refusal(Change::StoreFailed, -32603).await;
}

async fn check_resume_refusal(change: Change, code: i64) {
    let ctx = AppCtx::test_ctx();
    let chat_id = ctx
        .core
        .db
        .call(move |db| {
            let project = db.projects.create("/tmp/moved", None)?;
            let adapter = if matches!(change, Change::Moved) {
                "codex"
            } else {
                "claude"
            };
            let chat = db.chats.create(&mainframe_types::chat::NewChat {
                project_id: project.id,
                adapter_id: adapter.into(),
                ..Default::default()
            })?;
            match change {
                Change::Deleted => assert!(db.chats.mark_deleted(&chat.id)?),
                Change::StoreFailed => db
                    .connection()
                    .execute_batch("ALTER TABLE chats RENAME TO chats_gone")?,
                Change::Moved => {}
            }
            Ok(chat.id)
        })
        .await
        .unwrap();
    let (_id, connection, mut rx) = ctx.chat.facade_hub.register("claude".into());
    ctx.chat.facade_hub.attach(&connection, "unrelated");

    start_resume(
        resume_request(7, &chat_id),
        &ctx,
        &connection,
        Arc::new(EmptyPort),
    );

    let frames = drain(&mut rx).await;
    assert_eq!(frames.len(), 1, "only the refusal: {frames:?}");
    assert_eq!(frames[0]["id"], json!(7));
    assert_eq!(frames[0]["error"]["code"], json!(code));
    if code == -32002 {
        assert_eq!(frames[0]["error"]["data"]["sessionId"], json!(chat_id));
    }
    assert!(!connection.is_attached(&chat_id));
    assert!(connection.is_attached("unrelated"));
}
