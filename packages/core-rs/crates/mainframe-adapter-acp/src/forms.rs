use mainframe_types::adapter::{ControlBehavior, ControlRequest, ControlResponse};
use serde_json::{Value, json};

pub struct Form {
    message: String,
    fields: Vec<Field>,
}
struct Field {
    key: String,
    question: String,
    kind: String,
    required: bool,
    choices: Vec<(String, Value)>,
    schema: Value,
}

impl Form {
    pub fn parse(p: &Value) -> Option<Self> {
        if p["mode"] != "form" {
            return None;
        }
        let schema = &p["requestedSchema"];
        let properties = schema["properties"].as_object()?;
        if properties.is_empty() {
            return None;
        }
        let required = schema["required"].as_array();
        let fields = properties
            .iter()
            .map(|(key, s)| {
                let needed = required.is_some_and(|keys| keys.iter().any(|k| k == key));
                Field::parse(key, s, needed)
            })
            .collect::<Option<_>>()?;
        Some(Self {
            message: p["message"].as_str()?.into(),
            fields,
        })
    }

    /// A question per field, under the field's own key, carrying its schema
    /// and each choice's value so a form can ask for exactly what it asked.
    /// The form names no tool call: `Gates` sets the tool id to the request id.
    pub fn request(&self) -> ControlRequest {
        let questions: Vec<_> = self
            .fields
            .iter()
            .map(|f| {
                let options: Vec<_> = f
                    .choices
                    .iter()
                    .map(|(label, value)| json!({"label":label,"value":value}))
                    .collect();
                json!({"id":f.key,"header":self.message,"question":f.question,"options":options,
                   "multiSelect":f.kind=="array","schema":f.schema,"required":f.required})
            })
            .collect();
        ControlRequest {
            request_id: String::new(),
            tool_name: "AskUserQuestion".into(),
            tool_use_id: String::new(),
            input: [
                ("message".into(), json!(self.message)),
                ("questions".into(), json!(questions)),
            ]
            .into(),
            suggestions: vec![],
            decision_reason: None,
            options: None,
        }
    }

    pub fn answer(&self, r: &ControlResponse) -> Value {
        if r.behavior == ControlBehavior::Deny {
            return json!({"action":"decline"});
        }
        let answers = r.updated_input.as_ref().and_then(|i| i.get("answers"));
        let mut content = json!({});
        for f in &self.fields {
            let value = answers.and_then(|a| a.get(&f.key));
            match value.and_then(|v| f.convert(v)) {
                Some(v) => content[&f.key] = v,
                None if f.required || value.is_some() => return json!({"action":"cancel"}),
                None => {}
            }
        }
        json!({"action":"accept","content":content})
    }
}

impl Field {
    fn parse(key: &str, s: &Value, required: bool) -> Option<Self> {
        let kind = s["type"].as_str()?;
        let choices = match kind {
            "string" => choices(s)?,
            "array" => choices(&s["items"])?,
            "integer" | "number" => vec![],
            "boolean" => vec![("Yes".into(), json!(true)), ("No".into(), json!(false))],
            _ => return None,
        };
        let question = s["title"]
            .as_str()
            .or(s["description"].as_str())
            .unwrap_or(key);
        Some(Self {
            key: key.into(),
            question: question.into(),
            kind: kind.into(),
            required,
            choices,
            schema: s.clone(),
        })
    }
    fn convert(&self, v: &Value) -> Option<Value> {
        let select = |v: &Value| {
            if self.choices.is_empty() {
                return v.as_str().map(|s| json!(s));
            }
            self.choices
                .iter()
                .find(|(label, _)| v == label)
                .map(|(_, value)| value.clone())
        };
        match self.kind.as_str() {
            "array" => Some(Value::Array(
                v.as_array()?.iter().map(select).collect::<Option<_>>()?,
            )),
            "integer" => Some(json!(v.as_str()?.parse::<i64>().ok()?)),
            "number" => serde_json::Number::from_f64(v.as_str()?.parse().ok()?).map(Value::Number),
            _ => select(v),
        }
    }
}

fn choices(s: &Value) -> Option<Vec<(String, Value)>> {
    let mut out = vec![];
    if let Some(entries) = s["oneOf"].as_array().or(s["anyOf"].as_array()) {
        for entry in entries {
            let value = entry["const"].as_str()?;
            out.push((
                entry["title"].as_str().unwrap_or(value).into(),
                json!(value),
            ));
        }
    } else if let Some(entries) = s["enum"].as_array() {
        for value in entries {
            out.push((value.as_str()?.to_owned(), value.clone()))
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_skipped_field_titled_like_another_fields_key_stays_empty() {
        let form = Form::parse(&json!({"mode": "form", "message": "Set up",
            "requestedSchema": {"properties": {
                "name": {"type": "string", "title": "Project"},
                "owner": {"type": "string", "title": "name"}}}}))
        .unwrap();
        let given: ControlResponse =
            serde_json::from_value(json!({"requestId": "r", "toolUseId": "t",
            "behavior": "allow", "updatedInput": {"answers": {"name": "demo"}}}))
            .unwrap();
        assert_eq!(form.answer(&given)["content"], json!({"name": "demo"}));
    }
}
