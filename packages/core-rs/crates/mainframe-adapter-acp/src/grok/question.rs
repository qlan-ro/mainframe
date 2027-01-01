//! Grok's own question request, shown on the question card.

use mainframe_types::adapter::{ControlBehavior, ControlRequest, ControlResponse};
use serde_json::{Map, Value, json};

pub const METHOD: &str = "ask_user_question";
pub const TOOL: &str = "AskUserQuestion";

pub struct Questions(Vec<Value>);

impl Questions {
    pub fn parse(p: &Value) -> Option<Self> {
        let questions = p["questions"].as_array()?;
        let asked = |q: &Value| q["question"].is_string() && q["options"].is_array();
        (!questions.is_empty() && questions.iter().all(asked)).then(|| Self(questions.clone()))
    }

    pub fn request(&self, p: &Value) -> ControlRequest {
        ControlRequest {
            request_id: String::new(),
            tool_name: TOOL.into(),
            tool_use_id: p["toolCallId"].as_str().unwrap_or_default().into(),
            input: [("questions".into(), json!(self.0))].into(),
            suggestions: vec![],
            decision_reason: None,
            options: None,
        }
    }

    /// Grok reads answers by the question's text, and a typed one as `Other` with a note.
    pub fn answer(&self, r: &ControlResponse) -> Value {
        if r.behavior == ControlBehavior::Deny {
            return json!({"outcome":"cancelled"});
        }
        let given = r.updated_input.as_ref().and_then(|i| i.get("answers"));
        let (mut answers, mut notes) = (Map::new(), Map::new());
        for q in &self.0 {
            let Some(text) = q["question"].as_str() else {
                continue;
            };
            let by_id = q["id"].as_str().and_then(|id| given?.get(id));
            let Some(value) = by_id.or_else(|| given?.get(text)) else {
                continue;
            };
            let (picked, typed) = split(q, value);
            if let Some(typed) = typed {
                notes.insert(text.into(), json!({"notes":typed}));
            }
            let value = if q["multiSelect"] == true || typed.is_some() {
                json!(picked)
            } else if let Some(one) = picked.first() {
                json!(one)
            } else {
                continue;
            };
            answers.insert(text.into(), value);
        }
        if notes.is_empty() {
            json!({"outcome":"accepted","answers":answers})
        } else {
            json!({"outcome":"accepted","answers":answers,"annotations":notes})
        }
    }
}

fn split<'a>(question: &Value, value: &'a Value) -> (Vec<&'a str>, Option<&'a str>) {
    let given = match value {
        Value::Array(all) => all.iter().filter_map(Value::as_str).collect(),
        one => Vec::from_iter(one.as_str()),
    };
    let options = question["options"].as_array();
    let offered = |v: &&str| options.is_some_and(|all| all.iter().any(|o| o["label"] == **v));
    let (mut picked, typed): (Vec<_>, Vec<_>) = given.into_iter().partition(offered);
    let typed = typed.first().copied();
    if typed.is_some() {
        picked.push("Other");
    }
    (picked, typed)
}
