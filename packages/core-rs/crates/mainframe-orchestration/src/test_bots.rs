//! `MoveRequests` over [`FakePort`], which knows the bots' conversations.

use mainframe_types::session_move::NewMoveRequest;

use crate::errors::PortError;
use crate::ports::{BotKind, BoxFuture, MoveRequests};
use crate::test_port::FakePort;

impl MoveRequests for FakePort {
    fn bot_kind(&self, chat_id: &str) -> BoxFuture<'_, Result<Option<BotKind>, PortError>> {
        let state = self.lock();
        let kind = if state.bot_reads_fail {
            Err(PortError::Internal("bots unreadable".into()))
        } else {
            Ok(state.bots.get(chat_id).copied())
        };
        Box::pin(async { kind })
    }

    fn propose(&self, _: &str, _: NewMoveRequest) -> BoxFuture<'_, Result<String, PortError>> {
        Box::pin(async { Ok("move".into()) })
    }
}
