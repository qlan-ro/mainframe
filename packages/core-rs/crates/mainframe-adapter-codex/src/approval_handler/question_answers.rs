//! Each Codex question's answer, from what the viewer gave that question.
//!
//! The gate answers by question text, as the Claude CLI expects: the labels
//! in `updatedInput.answers`, the structured selection (chosen options, the
//! typed answer, the note) in `questionAnswers`, and a note in
//! `updatedInput.annotations`. Codex wants the answers by question id, with a
//! note as a `user_note: ` entry, the way its own client writes one.

use mainframe_adapter_api::ControlResponse;
use mainframe_types::adapter::ControlBehavior;
use serde_json::{Map, Value, json};

const NOTE_PREFIX: &str = "user_note: ";

struct Given<'a> {
    labels: Option<&'a Map<String, Value>>,
    structured: Option<&'a Map<String, Value>>,
    annotations: Option<&'a Map<String, Value>>,
}

impl<'a> Given<'a> {
    fn of(response: &'a ControlResponse) -> Self {
        let input = |key: &str| {
            response
                .updated_input
                .as_ref()
                .and_then(|m| m.get(key))
                .and_then(Value::as_object)
        };
        Self {
            labels: input("answers"),
            structured: response
                .question_answers
                .as_ref()
                .and_then(Value::as_object),
            annotations: input("annotations"),
        }
    }

    fn note(&self, question: &str) -> Option<&'a str> {
        let structured = self
            .structured
            .and_then(|m| m.get(question)?.get("notes")?.as_str());
        let annotated = || {
            self.annotations
                .and_then(|m| m.get(question)?.get("notes")?.as_str())
        };
        structured.or_else(annotated).filter(|n| !n.is_empty())
    }

    /// The labels and typed answer given to `question`, in order.
    fn answers(&self, question: &str) -> Vec<String> {
        let texts = |values: &[Value]| -> Vec<String> {
            values
                .iter()
                .filter_map(Value::as_str)
                .filter(|s| !s.is_empty())
                .map(str::to_owned)
                .collect()
        };
        if let Some(selection) = self.structured.and_then(|m| m.get(question)?.as_object()) {
            let mut chosen = selection
                .get("options")
                .and_then(Value::as_array)
                .map(|o| texts(o))
                .unwrap_or_default();
            chosen.extend(
                selection
                    .get("other")
                    .and_then(Value::as_str)
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned),
            );
            return chosen;
        }
        match self.labels.and_then(|m| m.get(question)) {
            Some(Value::String(s)) if !s.is_empty() => vec![s.clone()],
            Some(Value::Array(values)) => texts(values),
            _ => Vec::new(),
        }
    }
}

/// The message an older client sends as the whole answer, used only when a
/// single question was asked and no answer names it.
fn lone_message<'a>(
    questions: &[(String, String)],
    response: &'a ControlResponse,
) -> Option<&'a str> {
    (questions.len() == 1)
        .then_some(response.message.as_deref())
        .flatten()
        .filter(|m| !m.is_empty())
}

/// `{ [questionId]: { answers } }` for every question given an answer.
pub(super) fn per_question_answers(
    questions: &[(String, String)],
    response: &ControlResponse,
) -> Map<String, Value> {
    let given = Given::of(response);
    let mut out = Map::new();
    for (id, question) in questions {
        let mut answers = given.answers(question);
        if answers.is_empty() {
            continue;
        }
        answers.extend(given.note(question).map(|n| format!("{NOTE_PREFIX}{n}")));
        out.insert(id.clone(), json!({ "answers": answers }));
    }
    if out.is_empty()
        && let Some(message) = lone_message(questions, response)
    {
        out.insert(questions[0].0.clone(), json!({ "answers": [message] }));
    }
    out
}

/// The answers the frozen record keeps, keyed by question text in the
/// Claude answer store's shape, or `None` when nothing was answered.
pub(super) fn recorded_answers(
    questions: &[(String, String)],
    response: &ControlResponse,
) -> Option<Value> {
    if response.behavior == ControlBehavior::Deny {
        return None;
    }
    let given = Given::of(response);
    let mut out = Map::new();
    for (_, question) in questions {
        let answers = given.answers(question);
        if answers.is_empty() {
            continue;
        }
        let kept = match given.structured.and_then(|m| m.get(question)) {
            Some(selection) => selection.clone(),
            None => match given.note(question) {
                Some(notes) => json!({ "options": answers, "notes": notes }),
                None => json!(answers),
            },
        };
        out.insert(question.clone(), kept);
    }
    if out.is_empty()
        && let Some(message) = lone_message(questions, response)
    {
        out.insert(questions[0].1.clone(), json!(message));
    }
    (!out.is_empty()).then_some(Value::Object(out))
}
