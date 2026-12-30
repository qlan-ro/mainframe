//! A grant ends on every real path that ends its chat's process, and the
//! person's own message is what lifts their Stop.

use std::sync::Arc;

use mainframe_chat::chat_manager::{PromptRoute, PromptSubmission};
use mainframe_computer::ComputerError;
use mainframe_types::computer::{ComputerState, StopReason};
use tokio_util::sync::CancellationToken;

use super::tests::Daemon;
use crate::chat_test_support::{LiveStub, StubAdapter};
use crate::ctx::AppCtx;

/// A daemon whose chat has a live process.
async fn start() -> (Daemon, Arc<LiveStub>) {
    let adapter = StubAdapter::live("claude");
    let live = adapter.live.clone().unwrap();
    let ctx = AppCtx::test_ctx();
    ctx.core.adapter_registry.register(adapter);
    let daemon = Daemon::start(ctx).await;
    write(&daemon, "Test the app").await;
    (daemon, live)
}

/// The person's own message.
async fn write(daemon: &Daemon, text: &str) {
    let submission = PromptSubmission {
        text: text.into(),
        content: Vec::new(),
        attachment_ids: None,
        invocation: None,
        route: PromptRoute::Hold,
        message_id: None,
        turn_context: None,
        read_only: false,
    };
    let chats = &daemon.client.ctx.chat.chat_manager;
    let sent = chats.submit_prompt(&daemon.chat, submission).await;
    sent.map(|_| ()).unwrap();
}

async fn approve(daemon: &Daemon) {
    let chats = &daemon.client.ctx.chat.chat_manager;
    let session = chats.get_session_for_chat(&daemon.chat).unwrap();
    daemon.approve_for(&daemon.chat, session.id()).await;
}

/// Nothing pumps events here, so only the direct call can have revoked it.
#[tokio::test]
async fn a_process_exit_revokes_its_credential_without_the_event() {
    let (daemon, live) = start().await;
    approve(&daemon).await;
    let credentials = daemon.client.ctx.chat.orchestration.credentials();
    assert!(credentials.has_credential(&daemon.chat));
    live.sink(&daemon.chat).on_exit(Some(0));
    assert!(!credentials.has_credential(&daemon.chat));
    daemon.assert_released(&daemon.chat).await;
    let state = daemon.computer.state_of(&daemon.chat).await;
    let ended = StopReason::ProcessEnded;
    assert!(matches!(state, ComputerState::Stopped { reason, .. } if reason == ended));
}

#[tokio::test]
async fn archiving_ends_the_grant_and_forgets_the_chat() {
    let (daemon, _live) = start().await;
    let pump = daemon.client.ctx.chat.orchestration.spawn_event_loop();
    approve(&daemon).await;
    let route = format!("POST /api/chats/{}/archive", daemon.chat);
    daemon.client.data(&route, "").await;
    daemon.assert_released(&daemon.chat).await;
    forgotten(&daemon).await;
    pump.abort();
}

#[tokio::test]
async fn deleting_ends_the_grant_and_forgets_the_chat() {
    let (daemon, _live) = start().await;
    let pump = daemon.client.ctx.chat.orchestration.spawn_event_loop();
    approve(&daemon).await;
    let chats = &daemon.client.ctx.chat.chat_manager;
    assert!(chats.delete_chat(&daemon.chat, async {}).await.unwrap());
    daemon.assert_released(&daemon.chat).await;
    forgotten(&daemon).await;
    pump.abort();
}

/// Its entry is gone, so it reads like a chat that never asked.
async fn forgotten(daemon: &Daemon) {
    let gone = async {
        while daemon.computer.state_of(&daemon.chat).await != ComputerState::Ready {
            tokio::task::yield_now().await;
        }
    };
    let limit = std::time::Duration::from_secs(5);
    tokio::time::timeout(limit, gone).await.unwrap();
}

#[tokio::test]
async fn only_the_persons_message_lifts_a_stop() {
    let (mut daemon, live) = start().await;
    approve(&daemon).await;
    let ctx = daemon.client.ctx.clone();
    let chats = &ctx.chat.chat_manager;
    chats.interrupt_chat(&daemon.chat).await.unwrap();
    daemon.assert_released(&daemon.chat).await;
    let ask = async || daemon.ask(&daemon.chat, CancellationToken::new()).await;
    assert_eq!(ask().await, Err(ComputerError::StoppedByPerson));

    // How an agent or an automation writes.
    let sent = chats.send_message(&daemon.chat, "Go on", None, None);
    sent.await.unwrap();
    assert_eq!(ask().await, Err(ComputerError::StoppedByPerson));

    assert_eq!(daemon.state().await["state"], "stopped");

    write(&daemon, "Try once more").await;
    let chat = daemon.chat.clone();
    daemon.until(Some(chat), "ready").await;
    let ask = daemon.ask(&daemon.chat, CancellationToken::new());
    assert!(matches!(ask.await, Ok(ComputerState::Active { .. })));
    assert!(live.has_sink(&daemon.chat));
}
