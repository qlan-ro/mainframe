//! A question sent to a client without form support: a permission request
//! that offers a lone question's choices and a way to skip, with every
//! question listed in its description.

use mainframe_types::acp::permission::{PermissionOption, PermissionOptionKind};
use mainframe_types::adapter::{ControlRequest, ControlResponse};
use serde_json::{Map, json};

use crate::gate_questions::{Question, answer};
use crate::gates::{GateAnswerError, deny, reject_option};

/// What a client without forms is offered: each choice of a lone question,
/// plus a way to skip. Anything else is answered in the chat after skipping.
pub(crate) fn fallback_options(questions: &[Question]) -> Vec<PermissionOption> {
    let mut options: Vec<PermissionOption> = match questions {
        [question] => question
            .choices
            .iter()
            .enumerate()
            .map(|(index, choice)| PermissionOption {
                option_id: format!("choice-{index}"),
                name: choice.label.clone(),
                kind: PermissionOptionKind::AllowOnce,
                meta: None,
            })
            .collect(),
        _ => Vec::new(),
    };
    options.push(reject_option("Skip"));
    options
}

pub(crate) fn option_answer(
    request: &ControlRequest,
    questions: &[Question],
    selected: &PermissionOption,
) -> Result<ControlResponse, GateAnswerError> {
    if selected.kind != PermissionOptionKind::AllowOnce {
        return Ok(deny(request));
    }
    let unknown = || GateAnswerError::UnknownOption(selected.option_id.clone());
    let [question] = questions else {
        return Err(unknown());
    };
    let choice = selected
        .option_id
        .strip_prefix("choice-")
        .and_then(|index| index.parse::<usize>().ok())
        .and_then(|index| question.choices.get(index))
        .ok_or_else(unknown)?;
    let value = if question.multi {
        json!([choice.value])
    } else {
        choice.value.clone()
    };
    let content = Map::from_iter([(question.field.clone(), value)]);
    answer(request, questions, &content)
}

/// Every question and its choices in Markdown, for a permission request.
pub(crate) fn describe(questions: &[Question]) -> String {
    let mut text = String::new();
    for question in questions {
        match &question.header {
            Some(header) => text.push_str(&format!("**{header}**: {}\n", question.text)),
            None => text.push_str(&format!("**{}**\n", question.text)),
        }
        for choice in &question.choices {
            match &choice.description {
                Some(description) => text.push_str(&format!("- {}: {description}\n", choice.label)),
                None => text.push_str(&format!("- {}\n", choice.label)),
            }
        }
        text.push('\n');
    }
    if fallback_options(questions).len() == 1 {
        text.push_str("Skip this request, then answer in the chat.");
    }
    text.trim_end().to_string()
}

#[cfg(test)]
#[path = "gate_choices_tests.rs"]
mod tests;
