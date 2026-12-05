use super::AskUserQuestionAnswer;
use mainframe_types::shared_str::SharedStr;
use serde_json::{Map, Value};

#[derive(Debug, Clone)]
pub struct KnownQuestionOption {
    pub label: String,
}

/// A question as the call's input asked it, which a reply is read against.
#[derive(Debug, Clone)]
pub struct KnownQuestion {
    /// Codex's question id; `None` for a Claude question.
    pub id: Option<String>,
    pub question: String,
    pub multi_select: Option<bool>,
    pub options: Option<Vec<KnownQuestionOption>>,
}

fn entry(question: &KnownQuestion, answer: Vec<SharedStr>) -> AskUserQuestionAnswer {
    AskUserQuestionAnswer {
        question: question.question.clone(),
        question_id: question.id.clone(),
        answer,
        choices: None,
        other: None,
        other_index: None,
        preview: None,
        notes: None,
    }
}

fn selections(mut value: &str, question: &KnownQuestion) -> Vec<SharedStr> {
    if question.multi_select != Some(true) {
        return vec![value.into()];
    }
    let mut answers = Vec::new();
    loop {
        let label = question
            .options
            .iter()
            .flatten()
            .map(|option| option.label.as_str())
            .filter(|label| {
                !label.is_empty()
                    && value
                        .strip_prefix(label)
                        .is_some_and(|rest| rest.is_empty() || rest.starts_with(", "))
            })
            .max_by_key(|label| label.len());
        let Some(label) = label else {
            answers.push(value.into());
            return answers;
        };
        answers.push(label.into());
        if label == value {
            return answers;
        }
        value = &value[label.len() + 2..];
    }
}

pub(super) fn parse(
    mut body: &str,
    questions: &[KnownQuestion],
) -> Option<Vec<AskUserQuestionAnswer>> {
    body = body.trim_end();
    if let Some((answers, _)) = body.rsplit_once("\". Read the answers carefully") {
        body = &body[..answers.len() + 1];
    } else if let Some((answers, _)) = body.rsplit_once(". Read the answers carefully") {
        // The last answer carries a note, so no closing quote precedes the instruction.
        body = answers;
    } else if body.ends_with("\".") {
        body = &body[..body.len() - 1];
    }
    let mut answers = Vec::new();
    for question in questions.iter().rev() {
        let marker = format!("\"{}\"=\"", question.question);
        if let Some(value) = body.strip_prefix(&marker) {
            answers.push(noted(question, value)?);
            answers.reverse();
            return Some(answers);
        }
        let separator = format!(", {marker}");
        if let Some(boundary) = body.rfind(&separator) {
            answers.push(noted(question, &body[boundary + separator.len()..])?);
            body = &body[..boundary];
        }
    }
    None
}

/// One answer's value up to its closing quote, and the note the CLI writes
/// after it from the answer's `annotations` (`"Q"="A" notes: N`).
fn noted(question: &KnownQuestion, segment: &str) -> Option<AskUserQuestionAnswer> {
    let (value, notes) = match segment.rsplit_once("\" notes: ") {
        Some((value, notes)) => (value, Some(notes.trim()).filter(|notes| !notes.is_empty())),
        None => (segment.strip_suffix('"')?, None),
    };
    let mut answer = entry(question, selections(value, question));
    answer.notes = notes.map(str::to_owned);
    Some(answer)
}

/// The key `question`'s answer has in `answers`: its Codex id when the map
/// is keyed by id (any question's id is a key: the record Mainframe keeps
/// for Codex), else its text (the Claude CLI's map, or an older client's).
fn answer_key<'a>(
    answers: &Map<String, Value>,
    questions: &'a [KnownQuestion],
) -> impl Fn(&'a KnownQuestion) -> &'a str {
    let by_id = questions
        .iter()
        .any(|q| q.id.as_ref().is_some_and(|id| answers.contains_key(id)));
    move |question| match &question.id {
        Some(id) if by_id => id,
        _ => &question.question,
    }
}

/// A saved selection's answer: the chosen options, the typed answer and the note.
fn selection_answer(
    question: &KnownQuestion,
    selection: &Map<String, Value>,
) -> Option<AskUserQuestionAnswer> {
    let options = selection.get("options")?.as_array()?;
    let choices = labels(options)?;
    let other = selection
        .get("other")
        .and_then(Value::as_str)
        .map(SharedStr::from);
    let share_other = |text: &str| match &other {
        Some(other) if other.as_str() == text => other.clone(),
        _ => text.into(),
    };
    let legacy = match selection.get("legacy") {
        Some(Value::String(text)) => vec![share_other(text)],
        Some(Value::Array(values)) => values
            .iter()
            .map(|value| value.as_str().map(share_other))
            .collect::<Option<Vec<_>>>()?,
        _ => choices
            .iter()
            .cloned()
            .chain(other.iter().cloned())
            .collect(),
    };
    let mut answer = entry(question, legacy);
    answer.choices = Some(choices);
    answer.other_index = selection
        .get("otherIndex")
        .and_then(Value::as_u64)
        .and_then(|index| usize::try_from(index).ok())
        .filter(|index| other.is_some() && *index <= options.len());
    answer.other = other;
    answer.notes = selection
        .get("notes")
        .and_then(Value::as_str)
        .filter(|notes| !notes.is_empty())
        .map(str::to_owned);
    Some(answer)
}

pub(crate) fn structured_answers(
    answers: &Map<String, Value>,
    questions: &[KnownQuestion],
) -> Vec<AskUserQuestionAnswer> {
    let key = answer_key(answers, questions);
    questions
        .iter()
        .filter_map(|question| {
            let value = answers.get(key(question))?;
            if let Value::Object(selection) = value {
                return selection_answer(question, selection);
            }
            let answer = match value {
                Value::String(text) => vec![text.as_str().into()],
                Value::Array(values) => labels(values)?,
                _ => return None,
            };
            Some(entry(question, answer))
        })
        .collect()
}

fn labels(values: &[Value]) -> Option<Vec<SharedStr>> {
    values
        .iter()
        .map(|value| value.as_str().map(SharedStr::from))
        .collect()
}

pub(crate) fn render_question_reply(
    envelope: &Value,
    answers: Option<&[AskUserQuestionAnswer]>,
) -> Option<String> {
    envelope.get("answers")?.as_object()?;
    if let Some(reply) = envelope.get("originalReply").and_then(Value::as_str) {
        return Some(reply.to_owned());
    }
    Some(
        answers?
            .iter()
            .map(|entry| format!("{}: {}", entry.question, entry.answer.join(", ")))
            .collect::<Vec<_>>()
            .join("\n"),
    )
}

#[cfg(test)]
#[path = "parse_question_reply_tests.rs"]
mod tests;
