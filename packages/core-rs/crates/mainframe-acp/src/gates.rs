//! Gates on the facade: what a connection is sent for a pending
//! `ControlRequest`, and the parse of its answer back into a
//! `ControlResponse`. A question goes out as an `elicitation/create` form to
//! a client that advertised form support and as `session/request_permission`
//! to any other; every other gate is a permission request.

use std::collections::HashMap;

use mainframe_types::acp::elicitation::CreateElicitationResponse;
use mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE;
use mainframe_types::acp::jsonrpc::{JsonRpcRequest, RequestId};
use mainframe_types::acp::permission::{
    PermissionOption, PermissionOptionKind, RequestPermissionOutcome, RequestPermissionRequest,
    RequestPermissionResponse, RequestPermissionSubject, ToolCallPermissionSubject,
};
use mainframe_types::acp::tool_call::ToolCallUpdate;
use mainframe_types::adapter::{
    ControlBehavior, ControlRequest, ControlResponse, ControlUpdate, PermissionScope,
};
use serde_json::Value;

use crate::{gate_choices, gate_forms, gate_questions, gate_rich};

pub const OPTION_ALLOW_ONCE: &str = "allow-once";
pub const OPTION_ALLOW_ALWAYS: &str = "allow-always";
pub const OPTION_REJECT_ONCE: &str = "reject-once";

/// How a gate went out to one connection, which decides how its answer parses.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GateKind {
    Permission,
    Form,
}

/// The request one connection is sent for `request`: a form when it is a
/// question and the client renders forms, a permission request otherwise.
pub fn present(
    session_id: &str,
    request: &ControlRequest,
    forms: bool,
) -> (GateKind, JsonRpcRequest) {
    let id = gate_request_id(&request.request_id);
    match gate_questions::read(request) {
        Some(questions) if forms => (
            GateKind::Form,
            gate_forms::build_request(session_id, id, request, &questions),
        ),
        _ => (GateKind::Permission, build_request(session_id, id, request)),
    }
}

/// Parse a client's result for a gate delivered as `kind`.
pub fn parse_reply(
    kind: GateKind,
    request: &ControlRequest,
    result: Value,
) -> Result<ControlResponse, GateAnswerError> {
    let malformed = |error: serde_json::Error| GateAnswerError::Malformed(error.to_string());
    match kind {
        GateKind::Permission => {
            parse_answer(request, serde_json::from_value(result).map_err(malformed)?)
        }
        GateKind::Form => {
            let answer: CreateElicitationResponse =
                serde_json::from_value(result).map_err(malformed)?;
            gate_forms::parse_answer(request, answer.action)
        }
    }
}

/// An empty provider list permits only rejection. Claude supplies no list.
pub fn offered_options(request: &ControlRequest) -> Vec<PermissionOption> {
    if let Some(questions) = gate_questions::read(request) {
        return gate_choices::fallback_options(&questions);
    }
    match &request.options {
        Some(options) if !options.is_empty() => options.clone(),
        Some(_) => vec![reject_option("Reject")],
        None => claude_default_options(request),
    }
}

pub(crate) fn reject_option(name: &str) -> PermissionOption {
    PermissionOption {
        option_id: OPTION_REJECT_ONCE.into(),
        name: name.into(),
        kind: PermissionOptionKind::RejectOnce,
        meta: None,
    }
}

fn grantable(request: &ControlRequest) -> impl Iterator<Item = &ControlUpdate> {
    request
        .suggestions
        .iter()
        .filter(|update| update.grantable())
}

fn claude_description(request: &ControlRequest) -> Option<String> {
    if request.options.is_some() {
        return None;
    }
    let input = serde_json::to_string(&request.input).ok()?;
    let changes: Vec<_> = grantable(request).collect();
    if changes.is_empty() {
        return Some(input);
    }
    let rules = serde_json::to_string(&changes).ok()?;
    Some(format!(
        "{input}\nChoosing “Always allow” also applies these changes\n{rules}"
    ))
}

fn claude_default_options(request: &ControlRequest) -> Vec<PermissionOption> {
    let mut options = vec![PermissionOption {
        option_id: OPTION_ALLOW_ONCE.into(),
        name: "Allow once".into(),
        kind: PermissionOptionKind::AllowOnce,
        meta: None,
    }];
    if grantable(request).next().is_some() {
        options.push(PermissionOption {
            option_id: OPTION_ALLOW_ALWAYS.into(),
            name: "Always allow".into(),
            kind: PermissionOptionKind::AllowAlways,
            meta: None,
        });
    }
    options.push(reject_option("Reject"));
    options
}

fn behavior_for(kind: PermissionOptionKind) -> ControlBehavior {
    match kind {
        PermissionOptionKind::AllowOnce | PermissionOptionKind::AllowAlways => {
            ControlBehavior::Allow
        }
        PermissionOptionKind::RejectOnce | PermissionOptionKind::RejectAlways => {
            ControlBehavior::Deny
        }
    }
}

/// `PermissionOption.meta["_mainframe.dev"].updatedInput`: the answer payload
/// an adapter-supplied option carries (a provider's own option id).
fn updated_input_from_option(option: &PermissionOption) -> Option<HashMap<String, Value>> {
    let namespace = option.meta.as_ref()?.get(MAINFRAME_META_NAMESPACE)?;
    serde_json::from_value(namespace.get("updatedInput")?.clone()).ok()
}

/// The transcript tool call a gate belongs to. A synthetic id (a provider
/// form, a Codex question outside any item) names none.
pub(crate) fn tool_call_id(request: &ControlRequest) -> Option<String> {
    let id = request.tool_use_id.as_str();
    (!id.is_empty() && id != request.request_id).then(|| format!("tool:{id}"))
}

fn subject_for(request: &ControlRequest) -> Option<RequestPermissionSubject> {
    let tool_call_id = tool_call_id(request)?;
    Some(RequestPermissionSubject::ToolCall(
        ToolCallPermissionSubject {
            tool_call: ToolCallUpdate {
                tool_call_id,
                title: None,
                kind: None,
                status: None,
                content: None,
                locations: None,
                raw_input: None,
                raw_output: None,
                capabilities: None,
                meta: None,
            },
        },
    ))
}

/// The JSON-RPC request id a gate for `request_id` travels under, live and on
/// resume redelivery alike, as a permission request or a form.
pub fn gate_request_id(request_id: &str) -> RequestId {
    RequestId::String(format!("gate-{request_id}"))
}

/// The `session/request_permission` a connection is sent for `request`. Its
/// `_meta` carries the whole `ControlRequest` for Mainframe's own cards.
pub fn build_request(session_id: &str, id: RequestId, request: &ControlRequest) -> JsonRpcRequest {
    let (title, description) = match gate_questions::read(request) {
        Some(questions) => (
            gate_questions::title(request, &questions),
            Some(gate_choices::describe(&questions)),
        ),
        None => (
            format!("Allow {} to run?", request.tool_name),
            claude_description(request),
        ),
    };
    let payload = RequestPermissionRequest {
        session_id: session_id.to_string(),
        title,
        description,
        subject: subject_for(request),
        options: offered_options(request),
        meta: Some(serde_json::json!({
            MAINFRAME_META_NAMESPACE: { "controlRequest": request }
        })),
    };
    JsonRpcRequest {
        jsonrpc: "2.0".into(),
        id: Some(id),
        method: "session/request_permission".into(),
        params: Some(serde_json::to_value(payload).unwrap_or(Value::Null)),
    }
}

/// An answer that approves nothing. The facade turns each into one deny.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GateAnswerError {
    /// The client dismissed the request: a permission's `cancelled` outcome
    /// or a form's `cancel`.
    Cancelled,
    /// An `optionId` the gate never offered.
    UnknownOption(String),
    /// A rich answer whose behavior contradicts the option it names.
    Conflicting(String),
    /// Form content the requested schema does not allow.
    InvalidContent(String),
    /// A result that is not an answer of the gate's kind.
    Malformed(String),
}

/// Parse a `session/request_permission` answer. The named option must be one
/// the gate offered, and its kind decides the effect. A rich
/// `_mainframe.dev` answer for this request may refine that effect (edited
/// input, saved rules for an "always" option, plan execution mode, feedback)
/// but never change it.
pub fn parse_answer(
    request: &ControlRequest,
    response: RequestPermissionResponse,
) -> Result<ControlResponse, GateAnswerError> {
    let RequestPermissionOutcome::Selected { option_id } = &response.outcome else {
        return Err(GateAnswerError::Cancelled);
    };
    let options = offered_options(request);
    let selected = options
        .iter()
        .find(|option| &option.option_id == option_id)
        .ok_or_else(|| GateAnswerError::UnknownOption(option_id.clone()))?;
    if let Some(questions) = gate_questions::read(request) {
        return gate_choices::option_answer(request, &questions, selected);
    }
    let answer = option_answer(request, selected);
    match gate_rich::rich_answer(request, &response) {
        Some(rich) => gate_rich::refine(answer, rich, selected),
        None => Ok(answer),
    }
}

fn option_answer(request: &ControlRequest, selected: &PermissionOption) -> ControlResponse {
    let behavior = behavior_for(selected.kind);
    let passthrough = request.options.is_none() && behavior == ControlBehavior::Allow;
    ControlResponse {
        behavior,
        updated_input: if passthrough {
            Some(request.input.clone())
        } else {
            updated_input_from_option(selected)
        },
        updated_permissions: (passthrough && selected.kind == PermissionOptionKind::AllowAlways)
            .then(|| grantable(request).cloned().collect()),
        scope: matches!(selected.kind, PermissionOptionKind::AllowAlways)
            .then_some(PermissionScope::Session),
        ..deny(request)
    }
}

/// The deny `request` resolves to when its answer approves nothing.
pub fn deny(request: &ControlRequest) -> ControlResponse {
    ControlResponse {
        request_id: request.request_id.clone(),
        tool_use_id: request.tool_use_id.clone(),
        tool_name: Some(request.tool_name.clone()),
        behavior: ControlBehavior::Deny,
        updated_input: None,
        question_answers: None,
        updated_permissions: None,
        message: None,
        execution_mode: None,
        clear_context: None,
        scope: None,
    }
}

#[cfg(test)]
#[path = "gates_tests.rs"]
mod tests;
