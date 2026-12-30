//! Questions an Unattended chat asks: they wait ten minutes for the person,
//! then the agent goes on, and the chat lists what was decided without them.
use super::*;
use mainframe_types::settings::ExecutionMode;
use mainframe_types::sync::LockExt as _;
use mainframe_types::unattended::{DecidedAlone, answer_alone};
use tracing::warn;

impl ChatShared {
    pub(super) fn time_questions(&self, chat_id: &str, now: i64) -> bool {
        let chat = self.chat_or_db(chat_id);
        let unattended = chat.is_some_and(|chat| is_unattended(&chat));
        let mut permissions = self.permissions.lock_recover();
        permissions.start_clocks(chat_id, unattended, now)
    }

    pub(super) fn show_clocks(&self, chat: &mut Chat) {
        chat.question_clocks = Default::default();
        if is_unattended(chat) {
            chat.question_clocks = self.permissions.lock_recover().clocks(&chat.id);
        }
    }
}

fn is_unattended(chat: &Chat) -> bool {
    chat.permission_mode == Some(ExecutionMode::Yolo)
}

impl ChatManager {
    /// Answers every question whose time was up at `now`.
    pub async fn go_on_unattended(&self, now: i64) {
        let chats = self
            .shared
            .permissions
            .lock_recover()
            .chats_shown_requests();
        for chat_id in chats {
            if self.shared.time_questions(&chat_id, now) {
                self.show_chat(&chat_id);
            }
            let due: Vec<String> = {
                let permissions = self.shared.permissions.lock_recover();
                let clocks = permissions.clocks(&chat_id).into_iter();
                clocks
                    .filter(|(_, at)| *at <= now)
                    .map(|(id, _)| id)
                    .collect()
            };
            for request_id in due {
                self.decide_alone(&chat_id, &request_id, now).await;
            }
        }
    }

    async fn decide_alone(&self, chat_id: &str, request_id: &str, now: i64) {
        let open = self.shared.permissions.lock_recover().raised(chat_id);
        let request = open.into_iter().find(|open| open.request_id == request_id);
        let Some((response, decided)) = request.and_then(|open| answer_alone(&open, now)) else {
            return;
        };
        if let Err(error) = self.respond_to_permission(chat_id, response).await {
            warn!(chat_id, %error, "a question did not go on without the person");
            return;
        }
        self.keep_decisions(chat_id, |kept| kept.extend(decided));
    }

    /// Stops the question's clock: it waits for the person.
    pub fn hold_question(&self, chat_id: &str, request_id: &str) -> bool {
        let mut permissions = self.shared.permissions.lock_recover();
        let held = permissions.stop_clock(chat_id, request_id);
        drop(permissions);
        if held {
            self.show_chat(chat_id);
        }
        held
    }

    /// Takes a decision off the list to send the agent `answer` instead: the
    /// message for it. `None` when the list no longer has it.
    pub fn change_decision(&self, chat_id: &str, id: &str, answer: &str) -> Option<String> {
        let decided = self.get_chat(chat_id)?.decided_alone;
        let decision = decided.iter().find(|decision| decision.id == id)?;
        Some(decision.changed_to(answer))
    }

    pub fn drop_decision(&self, chat_id: &str, id: &str) {
        self.keep_decisions(chat_id, |kept| kept.retain(|decision| decision.id != id));
    }

    /// The person wrote to the chat, so they have seen the list and what it said. A side chat has no
    /// row of its own: writing in it counts for its parent.
    pub fn person_wrote(&self, chat_id: &str, at: &str) {
        self.keep_decisions(chat_id, Vec::clear);
        let Some(chat) = self.get_chat(chat_id) else {
            return;
        };
        let parent = chat.parent_chat_id.clone().flatten();
        let row = parent.filter(|_| super::side_chat::is_side_chat(&chat));
        let row = row.unwrap_or_else(|| chat_id.to_owned());
        let patch = ChatPatch {
            last_written_at: Some(at.to_owned()),
            unread_at: Some(None),
            ..Default::default()
        };
        let update = self.shared.prepare_live_update(&row, &patch);
        if let Some(cell) = self.get_active(&row) {
            let chat = &mut cell.lock_recover().chat;
            (chat.last_written_at, chat.unread_at) = (Some(at.to_owned()), None);
        }
        if let Some(chat) = self.get_chat(&row) {
            update.emit(chat, None);
        }
    }

    fn keep_decisions(&self, chat_id: &str, change: impl FnOnce(&mut Vec<DecidedAlone>)) {
        let Some(mut chat) = self.get_chat(chat_id) else {
            return;
        };
        let before = chat.decided_alone.clone();
        change(&mut chat.decided_alone);
        if chat.decided_alone == before {
            return;
        }
        if let Some(cell) = self.get_active(chat_id) {
            cell.lock_recover().chat.decided_alone = chat.decided_alone.clone();
        }
        let patch = ChatPatch {
            decided_alone: Some(chat.decided_alone.clone()),
            ..Default::default()
        };
        self.shared
            .prepare_live_update(chat_id, &patch)
            .emit(chat, None);
    }

    fn show_chat(&self, chat_id: &str) {
        if let Some(chat) = self.get_chat(chat_id) {
            self.shared
                .emit(DaemonEvent::ChatUpdated { chat, reason: None });
        }
    }
}
