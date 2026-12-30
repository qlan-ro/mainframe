//! Questions an agent asks while its chat is in Unattended: how long they wait
//! for the person, and what was decided without one.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use crate::adapter::{ControlBehavior, ControlRequest, ControlResponse};

/// Long enough for the phone to reach the person.
pub const QUESTION_WAIT_MS: i64 = 10 * 60_000;

const NO_RECOMMENDATION: &str =
    "The person is away and has not answered. Decide this yourself and go on.";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OfferedAnswer {
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

/// One question that went on without the person's answer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DecidedAlone {
    pub id: String,
    pub question: String,
    /// The recommended answers it went on with. Empty when the agent decided itself.
    #[serde(default)]
    pub answers: Vec<String>,
    #[serde(default)]
    pub options: Vec<OfferedAnswer>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub multi_select: bool,
    /// Epoch ms.
    pub at: i64,
}

/// The questions the agent itself asks in `request`. `None` for a permission, a
/// plan, a form of another program (it may grant something) and a secret.
fn own_questions(request: &ControlRequest) -> Option<&Vec<Value>> {
    if request.tool_name != "AskUserQuestion" || request.input.contains_key("message") {
        return None;
    }
    let questions = request.input.get("questions")?.as_array()?;
    let plain = |question: &Value| {
        question["question"].is_string()
            && question.get("schema").is_none_or(Value::is_null)
            && question["isSecret"] != true
    };
    (!questions.is_empty() && questions.iter().all(plain)).then_some(questions)
}

#[must_use]
pub fn may_go_on_alone(request: &ControlRequest) -> bool {
    own_questions(request).is_some()
}

/// The answer that lets the agent go on, with what it decides; `None` when
/// `request` has to wait for the person.
#[must_use]
pub fn answer_alone(
    request: &ControlRequest,
    at: i64,
) -> Option<(ControlResponse, Vec<DecidedAlone>)> {
    let questions = own_questions(request)?;
    let (mut answers, mut saved, mut decided) = (Map::new(), Map::new(), Vec::new());
    for (index, question) in questions.iter().enumerate() {
        let text = question["question"].as_str().unwrap_or_default();
        let key = question["id"].as_str().unwrap_or(text).to_owned();
        let multi_select = question["multiSelect"] == true;
        let options = offered(question);
        let picks = recommended(&options, multi_select);
        let (given, selection) = answer_with(&picks, multi_select);
        answers.insert(key.clone(), given);
        saved.insert(key, selection);
        decided.push(DecidedAlone {
            id: format!("{}-{index}", request.request_id),
            question: text.to_owned(),
            answers: picks.iter().map(|pick| unmarked(pick)).collect(),
            options: options
                .iter()
                .map(|option| OfferedAnswer {
                    label: unmarked(&option.label),
                    ..option.clone()
                })
                .collect(),
            multi_select,
            at,
        });
    }
    let mut input = request.input.clone();
    input.insert("answers".into(), Value::Object(answers));
    let response = ControlResponse {
        request_id: request.request_id.clone(),
        tool_use_id: request.tool_use_id.clone(),
        tool_name: Some(request.tool_name.clone()),
        behavior: ControlBehavior::Allow,
        updated_input: Some(input),
        question_answers: Some(Value::Object(saved)),
        updated_permissions: None,
        message: None,
        execution_mode: None,
        clear_context: None,
        scope: None,
    };
    Some((response, decided))
}

fn recommended(options: &[OfferedAnswer], multi_select: bool) -> Vec<&str> {
    let labels = options.iter().map(|option| option.label.as_str());
    let marked = labels.filter(|label| without_mark(label) != *label);
    marked
        .take(if multi_select { usize::MAX } else { 1 })
        .collect()
}

/// The answer the agent reads, and the one the chat keeps.
fn answer_with(picks: &[&str], multi_select: bool) -> (Value, Value) {
    let given = if picks.is_empty() {
        &[NO_RECOMMENDATION]
    } else {
        picks
    };
    let selection = if picks.is_empty() {
        json!({ "options": [], "other": NO_RECOMMENDATION })
    } else {
        json!({ "options": picks })
    };
    let given = if multi_select {
        json!(given)
    } else {
        json!(given.first())
    };
    (given, selection)
}

fn unmarked(label: &str) -> String {
    without_mark(label).to_owned()
}

fn offered(question: &Value) -> Vec<OfferedAnswer> {
    let options = question["options"].as_array().into_iter().flatten();
    options
        .filter_map(|option| {
            Some(OfferedAnswer {
                label: option["label"].as_str()?.to_owned(),
                description: option["description"].as_str().map(str::to_owned),
            })
        })
        .collect()
}

/// An agent marks the answer it recommends with this suffix.
fn without_mark(label: &str) -> &str {
    const MARK: &str = "(recommended)";
    let label = label.trim_end();
    let start = label.len().saturating_sub(MARK.len());
    match label.get(start..) {
        Some(end) if end.eq_ignore_ascii_case(MARK) => label[..start].trim_end(),
        _ => label,
    }
}

impl DecidedAlone {
    /// The person's own message that changes what was decided.
    #[must_use]
    pub fn changed_to(&self, answer: &str) -> String {
        let went_on = if self.answers.is_empty() {
            String::new()
        } else {
            format!(" You went on with “{}”.", self.answers.join(", "))
        };
        let question = self.question.replace('\n', "\n> ");
        format!("I have another answer to this question.{went_on}\n\n> {question}\n\n{answer}")
    }
}

#[cfg(test)]
#[path = "unattended_tests.rs"]
mod tests;
