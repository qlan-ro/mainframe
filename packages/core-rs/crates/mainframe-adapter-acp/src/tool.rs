mod diff;
mod google;
mod grok;
mod output;

pub use grok::asking_agent;

use mainframe_types::chat::{MessageContent as Block, MessageContentNode as Node};
use serde_json::{Map, Value};
use std::collections::HashMap;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Reads {
    Shell,
    File,
    Change,
    Answer,
    Other,
}

pub struct Shape {
    pub name: String,
    pub input: HashMap<String, Value>,
    pub reads: Reads,
    /// No shared card knows this call: it keeps the agent's own title and arguments.
    pub generic: bool,
}

#[derive(Default)]
pub struct Call {
    fields: Map<String, Value>,
    reads: Option<Reads>,
    pub denied: bool,
    /// The person's answer to a question, as the question card reads it.
    pub answer: Option<String>,
}

impl Call {
    pub fn of(tool: &Value) -> Self {
        let mut call = Self::default();
        call.merge(tool);
        call
    }
    /// ACP updates restate only what changed: a field they leave out keeps its value.
    pub fn merge(&mut self, update: &Value) {
        for (key, value) in update.as_object().into_iter().flatten() {
            if key != "sessionUpdate" && !value.is_null() {
                self.fields.insert(key.clone(), value.clone());
            }
        }
    }
    pub fn shown(&self) -> bool {
        self.reads.is_some()
    }
    pub fn status(&self) -> Option<&str> {
        self.fields.get("status")?.as_str()
    }
    pub fn finished(&self) -> bool {
        matches!(self.status(), Some("completed" | "failed" | "cancelled"))
    }
    pub fn ready(&self) -> bool {
        let filled = |key: &str| match self.fields.get(key) {
            Some(Value::Object(map)) => !map.is_empty(),
            Some(Value::Array(list)) => !list.is_empty(),
            _ => false,
        };
        if grok::waits(&self.fields) {
            return self.finished();
        }
        self.finished() || filled("rawInput") || filled("args") || filled("locations")
    }
    pub fn shape(&self) -> Shape {
        grok::shape(&self.fields)
            .or_else(|| google::shape(&self.fields))
            .or_else(|| standard(&self.fields))
            .unwrap_or_else(|| generic(&self.fields))
    }

    pub fn tool_use(&mut self, id: &str) -> Block {
        let Shape {
            name, input, reads, ..
        } = self.shape();
        self.reads = Some(reads);
        Block::Node(Node::ToolUse {
            id: id.into(),
            name,
            input,
            timing: None,
            command_execution: None,
            parent_tool_use_id: None,
        })
    }

    pub fn result(&self, id: &str, interrupted: bool) -> Block {
        let status = self.status().unwrap_or_default();
        let fields = &self.fields;
        let mut failed = status != "completed";
        let (content, change) = match self.reads.unwrap_or(Reads::Other) {
            Reads::Shell => {
                let (text, exit) = output::shell(fields);
                failed |= exit.is_some_and(|code| code != 0);
                (text, None)
            }
            Reads::File => (output::read(&output::text(fields)), None),
            Reads::Change => (
                output::text(fields),
                grok::edits(fields).or_else(|| diff::change(fields)),
            ),
            Reads::Answer => {
                failed &= self.answer.is_none();
                let told = || grok::answered(fields);
                (self.answer.clone().unwrap_or_else(told), None)
            }
            Reads::Other => (output::generic(fields), None),
        };
        let (structured_patch, original_file, modified_file) = change.unwrap_or_default();
        Block::Node(Node::ToolResult {
            tool_use_id: id.into(),
            content,
            is_error: failed,
            denied: self.denied && failed,
            interrupted: status == "cancelled" || (interrupted && failed),
            structured_patch,
            original_file,
            modified_file,
            images: vec![],
            parent_tool_use_id: None,
        })
    }
}

fn object(value: Option<&Value>) -> HashMap<String, Value> {
    value
        .and_then(Value::as_object)
        .map(|map| map.clone().into_iter().collect())
        .unwrap_or_default()
}

fn single_location(fields: &Map<String, Value>) -> Option<&str> {
    match fields.get("locations")?.as_array()?.as_slice() {
        [only] => only["path"].as_str(),
        _ => None,
    }
}

fn standard(fields: &Map<String, Value>) -> Option<Shape> {
    let path = single_location(fields)?;
    let (name, reads) = match fields.get("kind")?.as_str()? {
        "read" => ("Read", Reads::File),
        "edit" => ("Edit", Reads::Change),
        _ => return None,
    };
    Some(Shape {
        name: name.into(),
        input: HashMap::from([("file_path".into(), Value::from(path))]),
        reads,
        generic: false,
    })
}

fn generic(fields: &Map<String, Value>) -> Shape {
    let text = |key: &str| fields.get(key).and_then(Value::as_str);
    Shape {
        name: text("title").or(text("kind")).unwrap_or("Tool").into(),
        input: object(fields.get("rawInput").or(fields.get("args"))),
        reads: Reads::Other,
        generic: true,
    }
}

#[cfg(test)]
#[path = "tool_tests.rs"]
mod tests;
