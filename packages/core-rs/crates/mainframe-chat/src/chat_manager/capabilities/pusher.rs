use super::*;
use mainframe_services::push::StillWaiting;

pub trait Pusher: Send + Sync {
    fn set_notification_config(&self, _config: mainframe_types::settings::NotificationConfig) {}

    fn should_notify_permission(&self, tool_name: Option<&str>) -> bool;

    fn notify_task_complete(&self) -> bool;

    fn notify_session_error(&self) -> bool;

    fn notify_attention_request(&self) -> bool;

    fn send_push(&self, _msg: PushOut) {}

    fn send_request(
        &self,
        msg: PushOut,
        waiting: StillWaiting,
        _notice: mainframe_services::push::RequestNotice,
    ) {
        self.send_push_while_waiting(msg, waiting);
    }

    /// A push about something the agent waits for, which is worth sending late
    /// as long as `still_waiting` holds.
    fn send_push_while_waiting(&self, msg: PushOut, _still_waiting: StillWaiting) {
        self.send_push(msg);
    }

    /// The notice of an ended run. While someone is at a desktop it waits, for as long as
    /// `still_unread` holds, and goes out together with the others.
    fn send_ended(&self, msg: PushOut, _still_unread: StillWaiting) {
        self.send_push(msg);
    }
}
