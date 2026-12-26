use std::time::Duration;

use super::{OrchestrationPort, StubAdapter, setup};

#[tokio::test]
async fn an_agents_message_during_a_restart_that_is_called_off_still_arrives() {
    let (ctx, port, _, chat) = setup().await;
    ctx.core
        .adapter_registry
        .register(StubAdapter::live("claude"));
    let chats = &ctx.chat.chat_manager;
    chats.hold_work(Duration::from_secs(30));
    let sending = port.send(&chat, "All done");
    tokio::pin!(sending);
    tokio::select! {
        biased;
        sent = &mut sending => panic!("{sent:?}"),
        () = tokio::task::yield_now() => chats.release_work(),
    }
    sending.await.unwrap();
    let messages = serde_json::to_string(&port.messages(&chat).await).unwrap();
    assert!(messages.contains("All done"), "{messages}");
}
