//! A question gate as an `elicitation/create` form, sent only to a client
//! that advertised `capabilities.elicitation.form`, and the form's answer.

use mainframe_types::acp::elicitation::{
    ElicitationAction, ElicitationMode, FormElicitationRequest,
};
use mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE;
use mainframe_types::acp::jsonrpc::{JsonRpcRequest, RequestId};
use mainframe_types::adapter::{ControlRequest, ControlResponse};
use serde_json::{Map, Value, json};

use crate::gate_questions::{self, Question};
use crate::gates::{GateAnswerError, deny, tool_call_id};

/// `_meta._mainframe.dev` carries the `ControlRequest` Mainframe's own card
/// renders, and which form fields answer each of its questions, in order.
pub(crate) fn build_request(
    session_id: &str,
    id: RequestId,
    request: &ControlRequest,
    questions: &[Question],
) -> JsonRpcRequest {
    let mut properties = Map::new();
    let mut required = Vec::new();
    for question in questions {
        properties.insert(question.field.clone(), question.property());
        if let Some(other) = &question.other {
            properties.insert(other.clone(), Question::other_property());
        }
        if question.required {
            required.push(question.field.clone());
        }
    }
    let mut schema = json!({ "type": "object", "properties": properties });
    if !required.is_empty() {
        schema["required"] = json!(required);
    }
    let fields: Vec<Value> = questions
        .iter()
        .map(|question| json!({ "field": question.field, "other": question.other }))
        .collect();
    let params = FormElicitationRequest {
        mode: ElicitationMode::Form,
        session_id: session_id.to_string(),
        tool_call_id: tool_call_id(request),
        message: gate_questions::title(request, questions),
        requested_schema: schema,
        meta: Some(json!({ MAINFRAME_META_NAMESPACE: {
            "controlRequest": request,
            "questionFields": fields,
        } })),
    };
    JsonRpcRequest {
        jsonrpc: "2.0".into(),
        id: Some(id),
        method: "elicitation/create".into(),
        params: Some(serde_json::to_value(params).unwrap_or(Value::Null)),
    }
}

/// `accept` answers with its content; `decline` is the whole request skipped.
pub(crate) fn parse_answer(
    request: &ControlRequest,
    action: ElicitationAction,
) -> Result<ControlResponse, GateAnswerError> {
    let Some(questions) = gate_questions::read(request) else {
        return Err(GateAnswerError::Malformed(
            "a form answer to a permission".into(),
        ));
    };
    match action {
        ElicitationAction::Accept { content } => {
            gate_questions::answer(request, &questions, &content.unwrap_or_default())
        }
        ElicitationAction::Decline => Ok(deny(request)),
        ElicitationAction::Cancel => Err(GateAnswerError::Cancelled),
    }
}

#[cfg(test)]
#[path = "gate_forms_tests.rs"]
mod tests;
