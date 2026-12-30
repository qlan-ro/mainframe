//! Notes the questions a session gets while its chat is locked. A real session reports to the
//! chat under its own lock, so such a question can stop the whole daemon.

use super::*;
use std::sync::Weak;

#[derive(Default)]
pub struct LockProbe {
    chat: Mutex<Weak<Mutex<ActiveChat>>>,
    asked_under_lock: Mutex<Vec<&'static str>>,
}

impl LockProbe {
    pub fn watch(&self, chat: &Arc<Mutex<ActiveChat>>) {
        *self.chat.lock_recover() = Arc::downgrade(chat);
    }

    pub fn take_asked_under_lock(&self) -> Vec<&'static str> {
        std::mem::take(&mut *self.asked_under_lock.lock_recover())
    }

    /// Only for tests on one thread: there, a taken lock is held by the one who asks.
    pub(super) fn asked(&self, question: &'static str) {
        let Some(chat) = self.chat.lock_recover().upgrade() else {
            return;
        };
        if chat.try_lock().is_err() {
            self.asked_under_lock.lock_recover().push(question);
        }
    }
}
