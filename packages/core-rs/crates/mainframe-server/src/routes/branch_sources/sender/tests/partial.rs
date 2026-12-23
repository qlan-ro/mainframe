//! What a viewer reads while the owner's agent still writes.
use super::*;
use crate::routes::route_test_support::create_project;
use mainframe_types::chat::NewChat;

fn rows(frame: &frame::Frame) -> Value {
    let bytes = frame.bytes().unwrap();
    serde_json::from_slice::<Value>(&bytes).unwrap()["rows"].take()
}

#[tokio::test]
async fn a_viewer_reads_a_reply_while_it_is_written_and_a_new_share_waits_for_it() {
    let ctx = AppCtx::test_ctx();
    let adapter = StubAdapter::live("claude");
    let live = adapter.live.clone().unwrap();
    ctx.core.adapter_registry.register(adapter);
    let project = create_project(&ctx, "partial").await;
    let new = NewChat {
        project_id: project.id.clone(),
        adapter_id: "claude".into(),
        ..Default::default()
    };
    let created = ctx.core.db.call(move |db| db.chats.create(&new)).await;
    let w = Worker {
        history: Arc::new(StubHistory::new(Vec::new())),
        chat: created.unwrap().id,
        project: project.id,
        ctx,
    };
    let manager = &w.ctx.chat.chat_manager;
    let sent = manager.send_message(&w.chat, "Hello", None, None).await;
    sent.unwrap();
    let source = w.share("https://cloud.example", None).await;
    let written = said("m", "assistant", "Hi th").content;
    live.sink(&w.chat).on_message_partial("m", written);

    let Health::Live(Some(frame)) = inspect(&w.ctx, &source, &mut None, true).await else {
        panic!("the share ended");
    };
    let shown = rows(&frame);
    assert_eq!(
        (&shown[1]["text"], &shown[1]["complete"]),
        (&json!("Hi th"), &json!(false))
    );
    let reviewed = frame::snapshot(&w.ctx, &w.chat, None, None).await.unwrap();
    assert_eq!(rows(&reviewed).as_array().unwrap().len(), 1);
}
