//! `MoveRequests` and `SessionArchive` over [`FakePort`], which knows the bots' conversations.

use mainframe_types::chat::ChatStatus;
use mainframe_types::orchestration_chat::OpenedBy;
use mainframe_types::session_move::NewMoveRequest;

use crate::errors::{PortError, ToolError};
use crate::ports::{BotKind, BoxFuture, MoveRequests, SessionArchive};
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

    fn opened_by(&self, chat_id: &str) -> BoxFuture<'_, Result<OpenedBy, PortError>> {
        let state = self.lock();
        let mut opened = OpenedBy::default();
        let mut next = Some(chat_id.to_owned());
        while let Some(chat) = next.and_then(|id| state.chats.get(&id)) {
            opened.automation |= chat.in_automation_run;
            opened.task |=
                chat.parent_chat_id.is_some() && chat.parent_chat_id == chat.created_by_chat_id;
            next = chat.created_by_chat_id.clone();
        }
        Box::pin(async move { Ok(opened) })
    }

    fn propose(&self, _: &str, _: NewMoveRequest) -> BoxFuture<'_, Result<String, PortError>> {
        Box::pin(async { Ok("move".into()) })
    }
}

impl FakePort {
    fn set_archived(&self, chat_id: &str, status: ChatStatus) -> Result<(), PortError> {
        if let Some(why) = self.lock().kept.get(chat_id) {
            return Err(PortError::Public(ToolError::invalid(why)));
        }
        self.update(chat_id, |chat| chat.status = status);
        Ok(())
    }
}

impl SessionArchive for FakePort {
    fn closed_prs<'a>(&'a self, _: &'a str) -> BoxFuture<'a, Result<Vec<String>, PortError>> {
        let slow = self.lock().github_answers.clone();
        Box::pin(async move {
            if let Some(answers) = slow {
                answers.notified().await;
            }
            Ok(Vec::new())
        })
    }

    fn archive_finished<'a>(
        &'a self,
        chat_id: &'a str,
        _: &'a [String],
    ) -> BoxFuture<'a, Result<(), PortError>> {
        let result = self.set_archived(chat_id, ChatStatus::Archived);
        Box::pin(async { result })
    }

    fn restore<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Result<(), PortError>> {
        let result = self.set_archived(chat_id, ChatStatus::Active);
        Box::pin(async { result })
    }
}
