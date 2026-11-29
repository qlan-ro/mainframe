use super::{AskUserQuestionAnswer, KnownQuestion};
use mainframe_types::shared_str::SharedStr;
use serde_json::{Map, Value};

fn entry(question: &KnownQuestion, answer: Vec<SharedStr>) -> AskUserQuestionAnswer {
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
                return Some(answer);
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
mod tests {
    #[test]
    fn undecoded_question_result_keeps_original_content() {
        let block = serde_json::from_value(serde_json::json!({
            "type": "tool_result",
            "toolUseId": "toolu_ask",
            "content": r#"{"answers":{"Which DB?":"SQLite"}}"#,
            "isError": false,
        }))
        .unwrap();

        let result = crate::display_helpers::to_tool_call_result_with_decoders(
            &block,
            Some("AskUserQuestion"),
            None,
            &crate::decoders::NoopDecoders,
        )
        .unwrap();

        assert_eq!(result.content, r#"{"answers":{"Which DB?":"SQLite"}}"#);
        assert!(result.ask_user_question.is_none());
    }
}
