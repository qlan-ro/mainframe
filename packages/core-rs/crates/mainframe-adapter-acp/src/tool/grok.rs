//! Grok names a call's tool in `_meta`, beside the ACP fields.

use super::{Reads, Shape, diff, object, output};
use crate::grok::{answers, plan, question};
use mainframe_types::chat::DiffHunk;
use serde_json::{Map, Value};
use std::collections::HashMap;

fn meta(fields: &Map<String, Value>) -> Option<&Value> {
    fields.get("_meta")?.get("x.ai/tool")
}

fn name(fields: &Map<String, Value>) -> Option<&str> {
    meta(fields).map_or_else(|| planner(fields), |m| m["name"].as_str())
}

/// The unified CLI plans with a tool it tells only the title of.
fn planner(fields: &Map<String, Value>) -> Option<&'static str> {
    (fields.get("title")? == "CreatePlan").then_some(plan::METHOD)
}

/// The plan arrives with the request to leave plan mode, not with the call.
pub fn waits(fields: &Map<String, Value>) -> bool {
    name(fields) == Some(plan::METHOD)
}

pub fn shape(fields: &Map<String, Value>) -> Option<Shape> {
    let tool = name(fields)?;
    if meta(fields).is_none() {
        return Some(kept_plan(fields));
    }
    Some(known(tool, fields.get("rawInput")?).unwrap_or_else(|| {
        let label = meta(fields).and_then(|m| m["label"].as_str());
        let mut input = object(fields.get("rawInput"));
        input.remove("variant");
        Shape {
            name: label.unwrap_or(tool).into(),
            input,
            reads: Reads::Other,
            generic: false,
        }
    }))
}

/// The plan of a reopened chat, which the finished call holds.
fn kept_plan(fields: &Map<String, Value>) -> Shape {
    Shape {
        name: plan::TOOL.into(),
        input: HashMap::from([("plan".into(), output::text(fields).into())]),
        reads: Reads::Other,
        generic: false,
    }
}

/// A card's fields with Grok's names for them. The card is about the first.
type Fields = &'static [(&'static str, &'static str)];

fn card(tool: &str) -> Option<(&'static str, Reads, Fields)> {
    Some(match tool {
        "run_terminal_command" => (
            "Bash",
            Reads::Shell,
            &[("command", "command"), ("description", "description")],
        ),
        "read_file" => (
            "Read",
            Reads::File,
            &[
                ("file_path", "target_file"),
                ("offset", "offset"),
                ("limit", "limit"),
            ],
        ),
        "write" => (
            "Write",
            Reads::Change,
            &[("file_path", "file_path"), ("content", "content")],
        ),
        "search_replace" => (
            "Edit",
            Reads::Change,
            &[
                ("file_path", "file_path"),
                ("old_string", "old_string"),
                ("new_string", "new_string"),
                ("replace_all", "replace_all"),
            ],
        ),
        "list_dir" | "glob" => ("LS", Reads::Other, &[("path", "target_directory")]),
        "grep" => (
            "Grep",
            Reads::Other,
            &[("pattern", "pattern"), ("path", "path"), ("glob", "glob")],
        ),
        "web_search" => ("WebSearch", Reads::Other, &[("query", "query")]),
        "web_fetch" => ("WebFetch", Reads::Other, &[("url", "url")]),
        "todo_write" => ("TodoWrite", Reads::Other, &[("todos", "todos")]),
        question::METHOD => (question::TOOL, Reads::Answer, &[("questions", "questions")]),
        plan::METHOD => (plan::TOOL, Reads::Other, &[("plan", "plan")]),
        plan::ENTER_METHOD => (plan::ENTER_TOOL, Reads::Other, &[]),
        _ => return None,
    })
}

fn known(tool: &str, raw: &Value) -> Option<Shape> {
    if tool == "use_tool" {
        return Some(Shape {
            name: format!("mcp__{}", raw["tool_name"].as_str()?),
            input: object(raw.get("tool_input")),
            reads: Reads::Other,
            generic: false,
        });
    }
    let (name, reads, keys) = card(tool)?;
    let input: HashMap<String, Value> = keys
        .iter()
        .filter_map(|(to, from)| {
            let value = raw.get(from).filter(|v| !v.is_null() && *v != "")?;
            Some(((*to).to_owned(), value.clone()))
        })
        .collect();
    let told = keys
        .first()
        .is_none_or(|(about, _)| input.contains_key(*about));
    told.then(|| Shape {
        name: name.into(),
        input,
        reads,
        generic: false,
    })
}

/// A command's output, which Grok sends as bytes.
pub fn shell(raw: &Value) -> Option<(String, Option<i64>)> {
    if raw["type"] != "Bash" {
        return None;
    }
    let bytes: Option<Vec<u8>> = raw["output"]
        .as_array()?
        .iter()
        .map(|b| u8::try_from(b.as_u64()?).ok())
        .collect();
    let text = String::from_utf8_lossy(&bytes?).into_owned();
    Some(output::with_exit(text, raw["exit_code"].as_i64()))
}

/// What Grok was told, which is all a reopened chat has.
pub fn answered(fields: &Map<String, Value>) -> String {
    let text = output::text(fields);
    let asked = fields.get("rawInput").map(|raw| &raw["questions"]);
    asked
        .and_then(|asked| answers::recorded(asked, &text))
        .or_else(|| answers::picked(fields.get("rawOutput")?))
        .unwrap_or(text)
}

/// `1→text` lines, as the Read body numbers them.
pub fn numbered(text: &str) -> Option<String> {
    let line = |line: &str| {
        let (number, body) = line.split_once('→')?;
        let number: u64 = number.trim().parse().ok()?;
        Some(format!("{number}\t{body}"))
    };
    line(text.lines().next()?)?;
    let lines = text.lines().map(|l| line(l).unwrap_or_else(|| l.into()));
    Some(lines.collect::<Vec<_>>().join("\n"))
}

/// An edit's changed lines at their place in the file: its `diff` holds only the replaced text.
pub fn edits(fields: &Map<String, Value>) -> Option<diff::Change> {
    let applied = fields.get("rawOutput")?.get("EditsApplied")?;
    if name(fields)? != "search_replace" {
        return None;
    }
    let details = applied["edits"]["details"].as_array()?;
    let hunks: Vec<DiffHunk> = details.iter().filter_map(placed).flatten().collect();
    (!hunks.is_empty()).then(|| (Some(hunks.into()), None, None))
}

fn placed(edit: &Value) -> Option<Vec<DiffHunk>> {
    // A match that starts within a line leaves that line's start out.
    let prefix = edit["line_prefix"].as_str().unwrap_or_default();
    let text = |key: &str| Some(format!("{prefix}{}", edit[key].as_str()?));
    let mut hunks = diff::hunks(&text("old_string")?, &text("new_string")?);
    for hunk in &mut hunks {
        hunk.old_start += edit["old_line"].as_i64()? - 1;
        hunk.new_start += edit["new_line"].as_i64()? - 1;
    }
    Some(hunks)
}
