//! Google Antigravity names its tools in `name` and `args`, beside the ACP fields.

use super::{Reads, Shape, object};
use serde_json::{Map, Value, json};
use std::collections::HashMap;

pub fn shape(fields: &Map<String, Value>) -> Option<Shape> {
    let args = fields.get("args").or(fields.get("rawInput"))?.as_object()?;
    let text = |key: &str| args.get(key).and_then(Value::as_str);
    let shape = |name: &str, reads, input: &[(&str, Option<Value>)]| Shape {
        name: name.into(),
        input: input
            .iter()
            .filter_map(|(key, value)| Some(((*key).to_owned(), value.clone()?)))
            .collect(),
        reads,
        generic: false,
    };
    let path = || Some(json!(text("Path")?));
    Some(match fields.get("name")?.as_str()? {
        "run_command" => shape(
            "Bash",
            Reads::Shell,
            &[
                ("command", Some(json!(text("CommandLine")?))),
                ("description", text("toolSummary").map(Value::from)),
            ],
        ),
        "read_file" => shape("Read", Reads::File, &[("file_path", Some(path()?))]),
        "edit_file" => edit(args, path()?),
        "write_file" => shape(
            "Write",
            Reads::Change,
            &[
                ("file_path", Some(path()?)),
                ("content", text("Content").map(Value::from)),
            ],
        ),
        "call_mcp_tool" => Shape {
            name: format!("mcp__{}__{}", text("ServerName")?, text("ToolName")?),
            input: object(args.get("Arguments")),
            reads: Reads::Other,
            generic: false,
        },
        "search_web" => shape(
            "WebSearch",
            Reads::Other,
            &[("query", Some(json!(text("query")?)))],
        ),
        _ => return None,
    })
}

const REPLACEMENT: [(&str, &str); 2] = [("old_string", "Target"), ("new_string", "Replacement")];

fn edit(args: &Map<String, Value>, path: Value) -> Shape {
    let pair = |edit: &Map<String, Value>| -> Map<String, Value> {
        REPLACEMENT
            .iter()
            .filter_map(|(to, from)| {
                Some((
                    (*to).to_owned(),
                    edit.get(*from).filter(|v| v.is_string())?.clone(),
                ))
            })
            .collect()
    };
    let mut input = HashMap::from([("file_path".to_owned(), path)]);
    match args.get("Edits").and_then(Value::as_array) {
        Some(edits) => {
            let edits = edits.iter().filter_map(Value::as_object).map(pair);
            input.insert("edits".into(), edits.map(Value::Object).collect());
        }
        None => input.extend(pair(args)),
    }
    Shape {
        name: "Edit".into(),
        input,
        reads: Reads::Change,
        generic: false,
    }
}
