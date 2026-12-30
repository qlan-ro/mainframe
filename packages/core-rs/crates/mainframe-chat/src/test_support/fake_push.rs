//! The `Pusher` half of [`FakeDeps`]: the notification gates as plain flags
//! and a log of every push.

use mainframe_services::push::{RequestNotice, StillWaiting};
use mainframe_types::sync::LockExt as _;
use std::sync::Mutex;

use super::FakeDeps;
use crate::chat_manager::Pusher;
use crate::event_handler::PushOut;

pub(crate) struct FakePusher {
    pub(crate) permission: Mutex<bool>,
    pub(crate) task_complete: Mutex<bool>,
    pub(crate) session_error: Mutex<bool>,
    pub(crate) attention_request: Mutex<bool>,
    /// Every `send_push` call, in order.
    pub(crate) pushes: Mutex<Vec<PushOut>>,
    /// The check of each push that may be sent late, in order.
    pub(crate) waiting: Mutex<Vec<StillWaiting>>,
    /// What a phone that shows request details is sent, in order.
    pub(crate) notices: Mutex<Vec<RequestNotice>>,
}

impl Default for FakePusher {
    fn default() -> Self {
        Self {
            permission: Mutex::new(false),
            task_complete: Mutex::new(false),
            session_error: Mutex::new(false),
            attention_request: Mutex::new(true),
            pushes: Mutex::new(Vec::new()),
            waiting: Mutex::new(Vec::new()),
            notices: Mutex::new(Vec::new()),
        }
    }
}

impl FakePusher {
    pub(crate) fn pushes(&self) -> Vec<PushOut> {
        self.pushes.lock_recover().clone()
    }
}

impl Pusher for FakeDeps {
    fn should_notify_permission(&self, _tool_name: Option<&str>) -> bool {
        *self.push.permission.lock_recover()
    }
    fn notify_task_complete(&self) -> bool {
        *self.push.task_complete.lock_recover()
    }
    fn notify_session_error(&self) -> bool {
        *self.push.session_error.lock_recover()
    }
    fn notify_attention_request(&self) -> bool {
        *self.push.attention_request.lock_recover()
    }
    fn send_push(&self, msg: PushOut) {
        self.push.pushes.lock_recover().push(msg);
    }
    fn send_push_while_waiting(&self, msg: PushOut, still_waiting: StillWaiting) {
        self.send_push(msg);
        self.push.waiting.lock_recover().push(still_waiting);
    }
    fn send_ended(&self, msg: PushOut, still_unread: StillWaiting) {
        self.send_push_while_waiting(msg, still_unread);
    }
    fn send_request(&self, msg: PushOut, still_waiting: StillWaiting, notice: RequestNotice) {
        self.send_push_while_waiting(msg, still_waiting);
        self.push.notices.lock_recover().push(notice);
    }
}
