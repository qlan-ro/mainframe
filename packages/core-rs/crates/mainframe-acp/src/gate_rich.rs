//! A Mainframe client's rich answer to a permission request: it may refine
//! the option it selected (edited input, rules saved by an "always" option,
//! plan choices, feedback) but never replace it.

use mainframe_types::acp::extensions::{MAINFRAME_META_NAMESPACE, RichPermissionAnswer};
use mainframe_types::acp::permission::{
    PermissionOption, PermissionOptionKind, RequestPermissionResponse,
};
use mainframe_types::adapter::{ControlRequest, ControlResponse};

use crate::gates::GateAnswerError;

pub(crate) fn refine(
    mut answer: ControlResponse,
    rich: ControlResponse,
    selected: &PermissionOption,
) -> Result<ControlResponse, GateAnswerError> {
    if rich.behavior != answer.behavior {
        return Err(GateAnswerError::Conflicting(selected.option_id.clone()));
    }
    // A provider's own option id is the answer itself; edited input can't replace it.
    let pinned = answer
        .updated_input
        .as_ref()
        .is_some_and(|input| input.contains_key("acpOptionId"));
    if !pinned {
        answer.updated_input = rich.updated_input.or(answer.updated_input);
    }
    if matches!(selected.kind, PermissionOptionKind::AllowAlways) {
        answer.updated_permissions = rich.updated_permissions;
    }
    answer.question_answers = rich.question_answers;
    answer.message = rich.message;
    answer.execution_mode = rich.execution_mode;
    answer.clear_context = rich.clear_context;
    Ok(answer)
}

/// A rich answer counts only for the request it names, so a stale or forged
/// one can't resolve another gate. What it asks to save is judged by the chat
/// layer for every way an answer arrives (`ControlResponse::withhold_ungrantable`).
pub(crate) fn rich_answer(
    request: &ControlRequest,
    response: &RequestPermissionResponse,
) -> Option<ControlResponse> {
    let meta = response.meta.as_ref()?.get(MAINFRAME_META_NAMESPACE)?;
    let rich: RichPermissionAnswer = serde_json::from_value(meta.clone()).ok()?;
    let control = rich.control_response;
    if control.request_id != request.request_id || control.tool_use_id != request.tool_use_id {
        return None;
    }
    Some(control)
}
