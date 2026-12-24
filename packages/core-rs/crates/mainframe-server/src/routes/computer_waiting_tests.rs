//! A panel open on the Mac shows on the chats a client lists.

use std::time::Duration;

use mainframe_computer::protocol::FromHelper;
use mainframe_types::chat::Chat;
use mainframe_types::computer::{ComputerQuestion, ComputerState};
use mainframe_types::events::DaemonEvent;
use tokio_util::sync::CancellationToken;

use super::tests::Daemon;
use crate::ctx::AppCtx;
use crate::routes::route_test_support::{create_chat, new_chat};

impl Daemon {
    fn panel(&self, chat: &str, waiting: bool) {
        let chat_id = chat.to_owned();
        self.helper
            .event(FromHelper::WaitingForPerson { chat_id, waiting });
    }

    /// The next `chat.updated` of `id`.
    async fn updated(&mut self, id: &str) -> Chat {
        let next = async {
            loop {
                match self.events.recv().await.unwrap() {
                    DaemonEvent::ChatUpdated { chat, .. } if chat.id == id => return chat,
                    _ => {}
                }
            }
        };
        let next = tokio::time::timeout(Duration::from_secs(5), next);
        next.await.unwrap()
    }

    async fn use_app(&self, chat: &str) {
        let state = self.ask(chat, CancellationToken::new()).await;
        assert!(matches!(state, Ok(ComputerState::Active { .. })));
    }
}

#[tokio::test]
async fn a_side_chats_panel_shows_on_it_and_on_its_parent() {
    let mut daemon = Daemon::start(AppCtx::test_ctx()).await;
    let chats = daemon.client.ctx.chat.chat_manager.clone();
    let side = chats.open_side_chat(&daemon.chat).await.unwrap().id;
    daemon.use_app(&side).await;
    for waiting in [true, false] {
        daemon.panel(&side, waiting);
        let shown = daemon.updated(&side).await.computer_waiting;
        assert_eq!(shown, waiting.then_some(ComputerQuestion::Press));
        let parent = chats.get_chat(&daemon.chat).unwrap();
        assert_eq!(parent.side_chat_waiting, Some(waiting));
        assert_eq!(parent.computer_waiting, None);
    }
}

/// The strip in the chat reads the state again only when it is told to.
#[tokio::test]
async fn a_risky_buttons_panel_has_clients_read_the_chats_state_again() {
    let mut daemon = Daemon::start(AppCtx::test_ctx()).await;
    let chat = daemon.chat.clone();
    daemon.use_app(&chat).await;
    while daemon.events.try_recv().is_ok() {}
    daemon.panel(&chat, true);
    let told = async {
        loop {
            if let DaemonEvent::ComputerUpdated(update) = daemon.events.recv().await.unwrap() {
                return update.chat_id;
            }
        }
    };
    let told = tokio::time::timeout(Duration::from_secs(5), told).await;
    assert_eq!(told.unwrap(), Some(chat));
}

#[tokio::test]
async fn a_task_chats_panel_is_announced_on_the_chat_that_delegated_it() {
    let mut daemon = Daemon::start(AppCtx::test_ctx()).await;
    let task = create_chat(&daemon.client.ctx, new_chat(&daemon.project)).await;
    let (parent, child) = (daemon.chat.clone(), task.id.clone());
    let db = &daemon.client.ctx.core.db;
    let linked = db.call(move |d| {
        let link = "UPDATE chats SET parent_chat_id=?1 WHERE id=?2";
        d.connection().execute(link, [&parent, &child])?;
        let row = "INSERT INTO delegated_tasks
            (id,parent_chat_id,child_chat_id,status,depth,created_at,updated_at)
            VALUES ('task',?1,?2,'running',1,'now','now')";
        d.connection().execute(row, [&parent, &child])?;
        Ok(())
    });
    linked.await.unwrap();
    // What storing a delegated task does.
    for chat in [&daemon.chat, &task.id] {
        let chats = &daemon.client.ctx.chat.chat_manager;
        chats.refresh_agent_lineage(chat);
    }
    let parent = daemon.chat.clone();
    daemon.updated(&parent).await;
    daemon.use_app(&task.id).await;
    for waiting in [true, false] {
        daemon.panel(&task.id, waiting);
        let shown = daemon.updated(&parent).await.orchestration;
        assert_eq!(shown.delegated_waiting, Some(waiting));
    }
}
