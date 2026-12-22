//! A question gate (`AskUserQuestion`, whichever provider raised it) read
//! from its `ControlRequest`, and the answer that form content becomes: the
//! same `answers` and saved selections Mainframe's own question card sends.

use std::collections::HashSet;

use mainframe_types::adapter::{ControlBehavior, ControlRequest, ControlResponse};
use serde_json::{Map, Value, json};

use crate::gates::{GateAnswerError, deny};

const QUESTION_TOOL: &str = "AskUserQuestion";

pub(crate) struct Question {
    /// Where its answer goes in `answers`: the provider's id, else its text.
    pub key: String,
    /// Its form field, unique in the request (`unique_field`).
    pub field: String,
    /// The free-text field beside the choices, when the question takes one.
    pub other: Option<String>,
    pub text: String,
    pub header: Option<String>,
    pub choices: Vec<Choice>,
    pub multi: bool,
    /// A provider's own field schema (a Google form), sent as given.
    pub schema: Option<Value>,
    pub required: bool,
}

pub(crate) struct Choice {
    pub label: String,
    pub description: Option<String>,
    /// What a form sends for it: the provider's value, else the label.
    pub value: Value,
}

pub(crate) fn read(request: &ControlRequest) -> Option<Vec<Question>> {
    if request.tool_name != QUESTION_TOOL {
        return None;
    }
    let list = request.input.get("questions")?.as_array()?;
    let mut taken = HashSet::new();
    let questions: Vec<Question> = list
        .iter()
        .enumerate()
        .map(|(index, raw)| question(index, raw, &mut taken))
        .collect();
    (!questions.is_empty()).then_some(questions)
}

fn text_at<'a>(raw: &'a Value, key: &str) -> Option<&'a str> {
    raw.get(key)
        .and_then(Value::as_str)
        .filter(|text| !text.trim().is_empty())
}

fn other_field(field: &str) -> String {
    format!("{field}_other")
}

/// The provider's `id` when neither it nor the free-text field it needs is
/// taken yet, else `q{index}`, lengthened until both are free.
fn unique_fields(
    index: usize,
    id: Option<&str>,
    takes_text: bool,
    taken: &mut HashSet<String>,
) -> (String, Option<String>) {
    let other = |field: &str| takes_text.then(|| other_field(field));
    let is_taken = |field: &String| {
        taken.contains(field) || other(field).is_some_and(|other| taken.contains(&other))
    };
    let mut field = id.map_or_else(|| format!("q{index}"), str::to_string);
    if is_taken(&field) {
        field = format!("q{index}");
    }
    while is_taken(&field) {
        field.push('_');
    }
    let other = other(&field);
    taken.insert(field.clone());
    taken.extend(other.clone());
    (field, other)
}

fn question(index: usize, raw: &Value, taken: &mut HashSet<String>) -> Question {
    let id = text_at(raw, "id");
    let text = raw
        .as_str()
        .or(text_at(raw, "question"))
        .unwrap_or_default();
    let schema = raw
        .get("schema")
        .filter(|schema| schema.is_object())
        .cloned();
    let choices: Vec<Choice> = raw
        .get("options")
        .and_then(Value::as_array)
        .map(|options| options.iter().filter_map(choice).collect())
        .unwrap_or_default();
    let takes_text = schema.is_none()
        && !choices.is_empty()
        && raw.get("isOther").and_then(Value::as_bool) != Some(false);
    let (field, other) = unique_fields(index, id, takes_text, taken);
    Question {
        key: id.unwrap_or(text).to_string(),
        field,
        other,
        text: text.to_string(),
        header: text_at(raw, "header").map(str::to_string),
        choices,
        multi: raw.get("multiSelect").and_then(Value::as_bool) == Some(true),
        schema,
        required: raw.get("required").and_then(Value::as_bool) == Some(true),
    }
}

fn choice(raw: &Value) -> Option<Choice> {
    let label = text_at(raw, "label")?.to_string();
    Some(Choice {
        description: text_at(raw, "description").map(str::to_string),
        value: raw.get("value").cloned().unwrap_or_else(|| json!(label)),
        label,
    })
}

impl Question {
    /// Its form field: the provider's schema when it sent one, else a string
    /// (one choice or free text) or an array (several choices).
    pub(crate) fn property(&self) -> Value {
        if let Some(schema) = &self.schema {
            return schema.clone();
        }
        let mut property = json!({ "title": self.header.as_deref().unwrap_or(&self.text) });
        if self.header.is_some() {
            property["description"] = json!(self.text);
        }
        let options: Vec<Value> = self.choices.iter().map(Choice::option).collect();
        if options.is_empty() {
            property["type"] = json!("string");
        } else if self.multi {
            property["type"] = json!("array");
            property["items"] = json!({ "anyOf": options });
        } else {
            property["type"] = json!("string");
            property["oneOf"] = json!(options);
        }
        property
    }

    pub(crate) fn other_property() -> Value {
        json!({
            "type": "string",
            "title": "Other answer",
            "description": "Write your own answer if no choice fits.",
        })
    }

    fn picks(&self, raw: Option<&Value>) -> Result<Vec<String>, GateAnswerError> {
        let values: Vec<&Value> = match raw {
            None | Some(Value::Null) => Vec::new(),
            Some(Value::Array(items)) if self.multi || self.schema.is_some() => {
                items.iter().collect()
            }
            Some(value @ Value::Array(_)) => return Err(self.invalid(value)),
            Some(value) => vec![value],
        };
        let mut labels = Vec::new();
        for value in values {
            labels.extend(self.label(value)?);
        }
        Ok(labels)
    }

    /// The label a form value stands for; free text stands for itself.
    fn label(&self, value: &Value) -> Result<Option<String>, GateAnswerError> {
        if let Some(choice) = self.choices.iter().find(|choice| &choice.value == value) {
            return Ok(Some(choice.label.clone()));
        }
        match value {
            _ if !self.choices.is_empty() => Err(self.invalid(value)),
            Value::String(text) => Ok(Some(text.trim().to_string()).filter(|t| !t.is_empty())),
            Value::Number(number) => Ok(Some(number.to_string())),
            other => Err(self.invalid(other)),
        }
    }

    fn invalid(&self, value: &Value) -> GateAnswerError {
        let kind = match value {
            Value::Null => "null",
            Value::Bool(_) => "boolean",
            Value::Number(_) => "number",
            Value::String(_) => "string",
            Value::Array(_) => "array",
            Value::Object(_) => "object",
        };
        GateAnswerError::InvalidContent(format!("{}: unexpected {kind}", self.field))
    }
}

impl Choice {
    fn option(&self) -> Value {
        let mut option = json!({ "const": self.value, "title": self.label });
        if let Some(description) = &self.description {
            option["description"] = json!(description);
        }
        option
    }
}

/// The answer form content gives, keyed and shaped as the question card
/// sends it. Nothing answered is the whole request skipped: a deny.
pub(crate) fn answer(
    request: &ControlRequest,
    questions: &[Question],
    content: &Map<String, Value>,
) -> Result<ControlResponse, GateAnswerError> {
    let mut answers = Map::new();
    let mut saved = Map::new();
    for question in questions {
        let picks = question.picks(content.get(&question.field))?;
        let other = question
            .other
            .as_ref()
            .and_then(|field| content.get(field))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|text| !text.is_empty());
        let chosen: Vec<&str> = picks.iter().map(String::as_str).chain(other).collect();
        let Some(first) = chosen.first() else {
            continue;
        };
        let given = if question.multi {
            json!(chosen)
        } else {
            json!(first)
        };
        answers.insert(question.key.clone(), given);
        let mut selection = json!({ "options": picks });
        if let Some(other) = other {
            selection["other"] = json!(other);
        }
        saved.insert(question.key.clone(), selection);
    }
    if answers.is_empty() {
        return Ok(deny(request));
    }
    let mut input = request.input.clone();
    input.insert("answers".into(), Value::Object(answers));
    Ok(ControlResponse {
        behavior: ControlBehavior::Allow,
        updated_input: Some(input),
        question_answers: Some(Value::Object(saved)),
        ..deny(request)
    })
}

/// The one-line ask: the provider's message, the lone question, or a count.
pub(crate) fn title(request: &ControlRequest, questions: &[Question]) -> String {
    if let Some(message) = request.input.get("message").and_then(Value::as_str)
        && !message.trim().is_empty()
    {
        return message.to_string();
    }
    match questions {
        [question] if !question.text.is_empty() => question.text.clone(),
        [_] => "The agent has a question".to_string(),
        _ => format!("The agent has {} questions", questions.len()),
    }
}

#[cfg(test)]
#[path = "gate_questions_tests.rs"]
mod tests;
