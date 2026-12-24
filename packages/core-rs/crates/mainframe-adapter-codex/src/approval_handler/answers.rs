//! What `resolve` answers with: the decision an approval turns into, and the
//! per-question answers a `requestUserInput` turns into.

use mainframe_adapter_api::ControlResponse;
use mainframe_types::adapter::{ControlBehavior, PermissionScope};
use serde_json::{Value, json};

use super::question_answers::per_question_answers;
use super::{PendingApproval, mcp_approval};
use crate::jsonrpc::JsonRpcError;

/// Answer a `requestUserInput`, which expects
/// `{ answers: { [questionId]: { answers: string[] } } }`: each question id
/// carries the answer given to that question, and a question left
/// unanswered is left out.
pub(super) fn answer_user_input(
    entry: &PendingApproval,
    response: &ControlResponse,
) -> Result<(), JsonRpcError> {
    let answers = if entry.tool_name == "ExitPlanMode" {
        plan_exit_answers(entry, response)
    } else if response.behavior == ControlBehavior::Deny {
        serde_json::Map::new()
    } else {
        per_question_answers(&question_ids(entry, response), response)
    };
    tracing::info!(
        request_id = %response.request_id,
        behavior = ?response.behavior,
        tool_name = %entry.tool_name,
        answered = answers.len(),
        "codex user input resolved"
    );
    (entry.respond)(
        entry.json_rpc_id.clone(),
        json!({ "answers": Value::Object(answers) }),
    )
}

/// The plan exit's single answer string, under every question id.
fn plan_exit_answers(
    entry: &PendingApproval,
    response: &ControlResponse,
) -> serde_json::Map<String, Value> {
    let Some(answer) = exit_plan_mode_answer(entry, response) else {
        return serde_json::Map::new();
    };
    question_ids(entry, response)
        .into_iter()
        .map(|(id, _)| (id, json!({ "answers": [answer.clone()] })))
        .collect()
}

/// Answer an approval in the shape its request takes: an elicitation action
/// for an MCP tool, the decision string Codex names for the rest.
pub(super) fn answer_approval(
    entry: &PendingApproval,
    response: &ControlResponse,
) -> Result<(), JsonRpcError> {
    if entry.method == mcp_approval::METHOD {
        let answer = mcp_approval::answer(response);
        tracing::info!(
            request_id = %response.request_id,
            %answer,
            "codex MCP tool approval resolved"
        );
        return (entry.respond)(entry.json_rpc_id.clone(), answer);
    }
    // Session-scoped allow reaches Codex's own "stop asking
    // this session" decision, distinct from a one-off accept.
    let decision = if let Some(decisions) = &entry.terminal_decisions {
        super::terminal_input::decision(decisions, response)?
    } else {
        match (response.behavior, response.scope) {
            (ControlBehavior::Allow, Some(PermissionScope::Session)) => "acceptForSession",
            (ControlBehavior::Allow, _) => "accept",
            (ControlBehavior::Deny, _) => "decline",
        }
    };
    tracing::info!(request_id = %response.request_id, decision, "codex approval resolved");
    (entry.respond)(entry.json_rpc_id.clone(), json!({ "decision": decision }))
}

/// Each question's id and text. Prefer the questions captured when the
/// request arrived; fall back to those echoed in `updatedInput.questions`.
pub(super) fn question_ids(
    entry: &PendingApproval,
    response: &ControlResponse,
) -> Vec<(String, String)> {
    let pairs = |questions: &[Value]| -> Vec<(String, String)> {
        questions
            .iter()
            .filter_map(|q| {
                let id = q.get("id")?.as_str().filter(|s| !s.is_empty())?;
                let text = q.get("question").and_then(Value::as_str).unwrap_or("");
                Some((id.to_string(), text.to_string()))
            })
            .collect()
    };
    let captured = entry.questions.as_deref().map(pairs).unwrap_or_default();
    if !captured.is_empty() {
        return captured;
    }
    response
        .updated_input
        .as_ref()
        .and_then(|m| m.get("questions"))
        .and_then(Value::as_array)
        .map(|qs| pairs(qs))
        .unwrap_or_default()
}

/// Codex emits one option per group for `requestUserInput`; the gate and the
/// answer both work off the flattened list.
fn flat_labels(entry: &PendingApproval) -> Vec<String> {
    entry
        .option_labels
        .as_ref()
        .map(|groups| groups.iter().flatten().cloned().collect())
        .unwrap_or_default()
}

/// The plan-exit answer: `behavior` picks between Codex's own "yes"/"no"
/// labels, so that choice IS the answer and `updated_input` is ignored. The
/// shipped plan card sends both directions with no message, so a blank label
/// leaves the direction unsayable — `None`, which declines. Codex then keeps
/// planning and raises the gate again, where an empty answer string would
/// have read as a real choice.
fn exit_plan_mode_answer(entry: &PendingApproval, response: &ControlResponse) -> Option<String> {
    let flat_labels = flat_labels(entry);

    let find_by_prefix = |prefix: &str, fallback_index: usize| -> Option<String> {
        if let Some(m) = flat_labels
            .iter()
            .find(|l| l.to_lowercase().starts_with(prefix))
            && !m.trim().is_empty()
        {
            return Some(m.clone());
        }
        if let Some(f) = flat_labels.get(fallback_index)
            && !f.trim().is_empty()
        {
            return Some(f.clone());
        }
        response.message.clone().filter(|msg| !msg.is_empty())
    };

    if response.behavior == ControlBehavior::Deny
        && let Some(msg) = &response.message
        && !msg.is_empty()
    {
        tracing::warn!(
            request_id = %response.request_id,
            tool_name = %entry.tool_name,
            "plan-exit revise free-text not supported by requestUserInput; answering with the no label, or the message when that label is blank"
        );
    }

    let (direction, answer) = match response.behavior {
        ControlBehavior::Allow => ("yes", find_by_prefix("yes", 0)),
        ControlBehavior::Deny => ("no", find_by_prefix("no", 1)),
    };
    if answer.is_none() {
        tracing::warn!(
            request_id = %response.request_id,
            tool_name = %entry.tool_name,
            direction,
            "plan exit has no label for this direction; declining rather than answering blank"
        );
    }
    answer
}
