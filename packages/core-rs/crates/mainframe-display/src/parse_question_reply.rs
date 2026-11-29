use super::{AskUserQuestionAnswer, KnownQuestion};
use serde_json::{Map, Value};

fn entry(question: &KnownQuestion, answer: Vec<String>) -> AskUserQuestionAnswer {
    AskUserQuestionAnswer {
        question: question.question.clone(),
        answer,
        choices: None,
        other: None,
        other_index: None,
        preview: None,
        notes: None,
    }
}

fn selections(mut value: &str, question: &KnownQuestion) -> Vec<String> {
    if question.multi_select != Some(true) {
        return vec![value.to_owned()];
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
            answers.push(value.to_owned());
            return answers;
        };
        answers.push(label.to_owned());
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
    } else if body.ends_with("\".") {
        body = &body[..body.len() - 1];
    }
    let mut answers = Vec::new();
    for question in questions.iter().rev() {
        let marker = format!("\"{}\"=\"", question.question);
        if let Some(value) = body.strip_prefix(&marker) {
            answers.push(entry(
                question,
                selections(value.strip_suffix('"')?, question),
            ));
            answers.reverse();
            return Some(answers);
        }
        let separator = format!("\", {marker}");
        if let Some(boundary) = body.rfind(&separator) {
            let value = body[boundary + separator.len()..].strip_suffix('"')?;
            answers.push(entry(question, selections(value, question)));
            body = &body[..boundary + 1];
        }
    }
    None
}

pub(crate) fn structured_answers(
    answers: &Map<String, Value>,
    questions: &[KnownQuestion],
) -> Vec<AskUserQuestionAnswer> {
    questions
        .iter()
        .filter_map(|question| {
            let value = answers.get(&question.question)?;
            if let Value::Object(selection) = value {
                let options = selection.get("options")?.as_array()?;
                let choices = labels(options)?;
                let other = selection.get("other").and_then(Value::as_str);
                let mut legacy = choices.clone();
                legacy.extend(other.map(str::to_owned));
                let legacy = match selection.get("legacy") {
                    Some(Value::String(text)) => vec![text.clone()],
                    Some(Value::Array(values)) => labels(values)?,
                    _ => legacy,
                };
                let mut answer = entry(question, legacy);
                answer.choices = Some(choices);
                answer.other = selection
                    .get("other")
                    .and_then(Value::as_str)
                    .map(str::to_owned);
                answer.other_index = selection
                    .get("otherIndex")
                    .and_then(Value::as_u64)
                    .and_then(|index| usize::try_from(index).ok())
                    .filter(|index| other.is_some() && *index <= options.len());
                return Some(answer);
            }
            let answer = match value {
                Value::String(text) => vec![text.clone()],
                Value::Array(values) => labels(values)?,
                _ => return None,
            };
            Some(entry(question, answer))
        })
        .collect()
}

fn labels(values: &[Value]) -> Option<Vec<String>> {
    values
        .iter()
        .map(|value| value.as_str().map(str::to_owned))
        .collect()
}

pub(crate) fn render_question_reply(
    content: &str,
    answers: Option<&[AskUserQuestionAnswer]>,
) -> Option<String> {
    let envelope = serde_json::from_str::<Value>(content).ok()?;
    envelope.get("answers")?.as_object()?;
    if let Some(reply) = envelope.get("originalReply").and_then(Value::as_str) {
        return Some(reply.to_owned());
    }
    Some(
        answers
            .unwrap_or_default()
            .iter()
            .map(|entry| format!("{}: {}", entry.question, entry.answer.join(", ")))
            .collect::<Vec<_>>()
            .join("\n"),
    )
}
