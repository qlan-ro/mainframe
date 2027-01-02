//! `MoveRequests` over the database: records what an agent suggested for its
//! own chat. The user decides in the app, which also resolves the destination.

use std::sync::Arc;

use mainframe_chat::chat_manager::ChatManager;
use mainframe_db::orchestration::chats_awaiting_decision;
use mainframe_db::{DbError, session_move_requests};
use mainframe_orchestration::errors::{PortError, ToolError};
use mainframe_orchestration::ports::{BotKind, BoxFuture, MoveRequests};
use mainframe_types::orchestration_chat::OpenedBy;
use mainframe_types::session_move::NewMoveRequest;

use crate::db::Db;
use crate::routes::session_moves::eligible;

pub struct DbMoveRequests {
    chats: Arc<ChatManager>,
    db: Db,
}

impl DbMoveRequests {
    pub fn new(chats: Arc<ChatManager>, db: Db) -> Self {
        Self { chats, db }
    }
}

fn internal(error: DbError) -> PortError {
    PortError::Internal(format!("suggested move: {error}"))
}

fn refuse(reason: &str) -> PortError {
    PortError::Public(ToolError::invalid(reason))
}

impl MoveRequests for DbMoveRequests {
    fn bot_kind(&self, chat_id: &str) -> BoxFuture<'_, Result<Option<BotKind>, PortError>> {
        let chat_id = chat_id.to_owned();
        Box::pin(async move {
            self.db
                .call(move |db| eligible::bot_kind(db, &chat_id))
                .await
                .map_err(internal)
        })
    }

    fn opened_by(&self, chat_id: &str) -> BoxFuture<'_, Result<OpenedBy, PortError>> {
        let chat_id = chat_id.to_owned();
        Box::pin(async move {
            let read = self.db.call(move |db| db.chats.opened_by(&chat_id)).await;
            read.map_err(|error| PortError::Internal(format!("who opened the chat: {error}")))
        })
    }

    fn propose(
        &self,
        chat_id: &str,
        request: NewMoveRequest,
    ) -> BoxFuture<'_, Result<String, PortError>> {
        let id = chat_id.to_owned();
        Box::pin(async move {
            let chat = self.chats.get_chat(&id);
            let chat = chat.ok_or_else(|| refuse("The calling chat no longer exists."))?;
            let refusal = eligible::refusal(&self.db, &chat).await.map_err(internal)?;
            if let Some(reason) = refusal {
                return Err(refuse(reason));
            }
            let key = id.clone();
            let (recorded, is_new) = self
                .db
                .call(move |db| {
                    let conn = db.connection();
                    let waited = chats_awaiting_decision(conn)?.contains(&key);
                    Ok((
                        session_move_requests::propose(conn, &key, &request)?,
                        !waited,
                    ))
                })
                .await
                .map_err(internal)?;
            if is_new {
                let ask = "The agent suggests continuing this session elsewhere".to_owned();
                self.chats
                    .announce_decision(&id, "chat_move_propose", "Hand-off suggested", ask);
            }
            Ok(recorded.id)
        })
    }
}
