//! An answer given on a notification, which names only what the notification showed.

use mainframe_types::adapter::{ControlBehavior, ControlResponse};
use mainframe_types::sync::LockExt as _;

use super::ChatPermissionHandler;

impl ChatPermissionHandler {
    pub(crate) async fn answer_notice(
        &self,
        chat_id: &str,
        id: &str,
        behavior: ControlBehavior,
        command: Option<&str>,
    ) -> bool {
        use mainframe_services::push::{NoticeChoice, notice_choice};
        let Some(active) = self.shared.active(chat_id) else {
            return false;
        };
        if !Self::session_spawned(&active) {
            return false;
        }
        let Some(request) = self
            .shared
            .permissions
            .lock_recover()
            .for_notice(chat_id, id)
        else {
            return false;
        };
        let lock = self
            .answers
            .get(&format!("{chat_id}/{}", request.request_id));
        let Ok(_guard) = lock.try_lock() else {
            return false;
        };
        let folder = self.shared.session_folder(chat_id);
        let allowed = match (behavior, notice_choice(&request, folder.as_deref())) {
            (ControlBehavior::Allow, NoticeChoice::Command(whole)) => command == Some(whole),
            (ControlBehavior::Deny, NoticeChoice::Command(_) | NoticeChoice::Reject) => {
                command.is_none()
            }
            _ => false,
        };
        if !allowed
            || self
                .shared
                .permissions
                .lock_recover()
                .for_notice(chat_id, id)
                .as_ref()
                != Some(&request)
        {
            return false;
        }
        let response = notice_response(request, behavior);
        self.handle_normal_permission(chat_id, active, response)
            .await
            .is_ok()
    }
}

fn notice_response(
    request: mainframe_types::adapter::ControlRequest,
    behavior: ControlBehavior,
) -> ControlResponse {
    ControlResponse {
        request_id: request.request_id,
        tool_use_id: request.tool_use_id,
        tool_name: Some(request.tool_name),
        behavior,
        updated_input: None,
        question_answers: None,
        updated_permissions: None,
        message: None,
        execution_mode: None,
        clear_context: None,
        scope: Some(mainframe_types::adapter::PermissionScope::Once),
    }
}
