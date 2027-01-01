//! A question's answers in the form the question card reads.

use serde_json::{Map, Value, json};

pub const SKIPPED: &str = "User skipped the question";
const ACCEPTED: &str = "User has answered your questions: ";
const ACCEPTED_BY_ID: &str = "User questions responses:";
const CONTINUE: &str = ". You can now continue";
const DECLINED: &str = "User declined to answer";
const NOTES: &str = " user notes: ";

/// Grok tells its model the answers in one of two wordings, and keeps only that.
pub fn recorded(asked: &Value, told: &str) -> Option<String> {
    if told.starts_with(DECLINED) {
        return Some(SKIPPED.into());
    }
    let asked = asked.as_array()?;
    let answer: fn(&[Value], &Value, &str) -> Option<Value> = if told.starts_with(ACCEPTED) {
        by_text
    } else if told.starts_with(ACCEPTED_BY_ID) {
        by_id
    } else {
        return None;
    };
    let answers: Map<String, Value> = asked
        .iter()
        .filter_map(|q| Some((q["question"].as_str()?.into(), answer(asked, q, told)?)))
        .collect();
    (!answers.is_empty()).then(|| json!({ "answers": answers }).to_string())
}

/// The choices by themselves, for a wording that names a question by an id the call left out.
pub fn picked(output: &Value) -> Option<String> {
    let all = output["UserAnswered"]["answers"].as_array()?.iter();
    let answers: Map<String, Value> = all
        .filter_map(|a| Some((a["question"].as_str()?.into(), a["picked"].clone())))
        .collect();
    (!answers.is_empty()).then(|| json!({ "answers": answers }).to_string())
}

fn marker(question: &Value) -> Option<String> {
    Some(format!("\"{}\"=\"", question["question"].as_str()?))
}

/// `"Question"="Label, Label" user notes: typed`, one after another.
fn by_text(asked: &[Value], question: &Value, told: &str) -> Option<Value> {
    let rest = told.split_once(&marker(question)?)?.1;
    let next = asked.iter().filter_map(marker);
    let end = next
        .filter_map(|m| rest.find(&format!(", {m}")))
        .chain(rest.rfind(CONTINUE))
        .min()
        .unwrap_or(rest.len());
    let (labels, notes) = match rest[..end].split_once(NOTES) {
        Some((labels, notes)) => (labels, Some(notes)),
        None => (&rest[..end], None),
    };
    let labels = labels.rsplit_once('"')?.0;
    Some(chosen(question, "label", labels, notes))
}

/// `Question id: Selected option(s) id, id` or `Question id: typed`, a line each.
fn by_id(_: &[Value], question: &Value, told: &str) -> Option<Value> {
    let start = format!("Question {}: ", question["id"].as_str()?);
    let line = told.lines().find_map(|line| line.strip_prefix(&start))?;
    Some(match line.strip_prefix("Selected option(s) ") {
        Some(ids) => chosen(question, "id", ids, None),
        None => json!([line]),
    })
}

fn chosen(question: &Value, key: &str, joined: &str, typed: Option<&str>) -> Value {
    let joined = format!(", {joined}, ");
    let options = question["options"].as_array().into_iter().flatten();
    options
        .filter(|o| {
            let name = o[key].as_str();
            name.is_some_and(|name| joined.contains(&format!(", {name}, ")))
        })
        .filter_map(|o| o["label"].as_str())
        .chain(typed)
        .collect()
}

#[cfg(test)]
#[path = "answers_tests.rs"]
mod tests;
