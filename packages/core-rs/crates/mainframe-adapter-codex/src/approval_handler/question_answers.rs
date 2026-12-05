//! Each Codex question's answer, from what the viewer gave that question.
//!
//! The gate answers in the Claude CLI's three shapes: the labels in
//! `updatedInput.answers`, the structured selection (chosen options, the
//! typed answer, the note) in `questionAnswers`, and a note in
//! `updatedInput.annotations`. It keys them by Codex question id, since two
//! Codex questions may share their text; an older client keys them by text.
//! Codex wants the answers by question id, with a note as a `user_note: `
//! entry, the way its own client writes one.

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
    /// Each question with the key its answer was given under: the question
    /// id when any answer is keyed by one, else the question text.
    fn keyed<'q>(&self, questions: &'q [(String, String)]) -> Vec<(&'q str, &'q str)> {
        let has = |key: &str| {
            [self.labels, self.structured, self.annotations]
                .iter()
                .flatten()
                .any(|m| m.contains_key(key))
        };
        let by_id = questions.iter().any(|(id, _)| has(id));
        questions
            .iter()
            .map(|(id, text)| (id.as_str(), if by_id { id.as_str() } else { text.as_str() }))
            .collect()
    }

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

    fn note(&self, key: &str) -> Option<&'a str> {
        let structured = self
            .structured
            .and_then(|m| m.get(key)?.get("notes")?.as_str());
        let annotated = || {
            self.annotations
                .and_then(|m| m.get(key)?.get("notes")?.as_str())
        };
        structured.or_else(annotated).filter(|n| !n.is_empty())
    }

    /// The labels and typed answer given under `key`, in order.
    fn answers(&self, key: &str) -> Vec<String> {
        let texts = |values: &[Value]| -> Vec<String> {
            values
                .iter()
                .filter_map(Value::as_str)
                .filter(|s| !s.is_empty())
                .map(str::to_owned)
                .collect()
        };
        if let Some(selection) = self.structured.and_then(|m| m.get(key)?.as_object()) {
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
        match self.labels.and_then(|m| m.get(key)) {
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
    for (id, key) in given.keyed(questions) {
        let mut answers = given.answers(key);
        if answers.is_empty() {
            continue;
        }
        answers.extend(given.note(key).map(|n| format!("{NOTE_PREFIX}{n}")));
        out.insert(id.to_owned(), json!({ "answers": answers }));
    }
    if out.is_empty()
        && let Some(message) = lone_message(questions, response)
    {
        out.insert(questions[0].0.clone(), json!({ "answers": [message] }));
    }
    out
}

/// The answers the frozen record keeps, in the Claude answer store's shape
/// but keyed by question id, or `None` when nothing was answered.
pub(super) fn recorded_answers(
    questions: &[(String, String)],
    response: &ControlResponse,
) -> Option<Value> {
    if response.behavior == ControlBehavior::Deny {
        return None;
    }
    let given = Given::of(response);
    let mut out = Map::new();
    for (id, key) in given.keyed(questions) {
        let answers = given.answers(key);
        if answers.is_empty() {
            continue;
        }
        let kept = match given.structured.and_then(|m| m.get(key)) {
            Some(selection) => selection.clone(),
            None => match given.note(key) {
                Some(notes) => json!({ "options": answers, "notes": notes }),
                None => json!(answers),
            },
        };
        out.insert(id.to_owned(), kept);
    }
    if out.is_empty()
        && let Some(message) = lone_message(questions, response)
    {
        out.insert(questions[0].0.clone(), json!(message));
    }
    (!out.is_empty()).then_some(Value::Object(out))
}
