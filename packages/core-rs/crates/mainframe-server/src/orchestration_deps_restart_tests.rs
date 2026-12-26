use std::sync::Arc;
use std::time::Duration;

use mainframe_automations::ports::AgentPort;
use mainframe_runtime::test_support::poll_until;
use mainframe_types::events::{ChatUpdatedReason, DaemonEvent};

use super::{OrchestrationPort, StubAdapter, setup};
use crate::automations_deps::{ChatManagerPort, DaemonAgentPort};
use crate::ctx::GitFactory;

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

#[tokio::test]
async fn a_correction_waits_for_a_restart_and_goes_out_unless_its_run_is_cancelled() {
    for cancelled in [false, true] {
        let (ctx, port, _, chat) = setup().await;
        let core = &ctx.core;
        core.adapter_registry.register(StubAdapter::live("claude"));
        let chats = &ctx.chat.chat_manager;
        let agent_chats = ChatManagerPort::new(chats.clone(), core.adapter_registry.clone());
        let agents = DaemonAgentPort::new(
            Arc::new(agent_chats),
            core.broadcast.clone(),
            core.db.clone(),
            GitFactory,
        );
        let shown = async || {
            let messages = serde_json::to_string(&port.messages(&chat).await).unwrap();
            messages.contains("Return only JSON")
        };

        chats.hold_work(Duration::from_secs(30));
        let correcting = agents.retry(&chat, "Return only JSON");
        tokio::pin!(correcting);
        tokio::select! {
            biased;
            ended = &mut correcting => panic!("{ended:?}"),
            () = tokio::task::yield_now() => {}
        }
        if cancelled {
            agents.cancel(&chat).await.unwrap();
            assert!(correcting.await.is_err());
            chats.release_work();
            assert!(!shown().await);
            continue;
        }
        chats.release_work();
        tokio::select! {
            ended = &mut correcting => panic!("{ended:?}"),
            sent = poll_until(Duration::from_secs(10), Duration::from_millis(5), shown) => sent.unwrap(),
        }
        let reason = Some(ChatUpdatedReason::Completed);
        let chat = chats.get_chat(&chat).unwrap();
        core.broadcast
            .send(DaemonEvent::ChatUpdated { chat, reason })
            .unwrap();
        correcting.await.unwrap();
    }
}
