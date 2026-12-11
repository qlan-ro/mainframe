//! What a CLI transcript says about the background commands it launched.

use std::collections::HashMap;

use serde_json::Value;
use tokio::fs::File;
use tokio::io::{AsyncBufReadExt as _, BufReader};

pub(super) struct BashCall {
    pub id: String,
    pub command: String,
    pub description: String,
}

/// The launching Bash call of each background task `session` started, keyed
/// by task id.
pub(super) async fn read_tasks(path: Option<&str>, session: &str) -> HashMap<String, BashCall> {
    let mut tasks = HashMap::new();
    let Some(path) = path else {
        return tasks;
    };
    let Ok(file) = File::open(path).await else {
        return tasks;
    };
    let mut calls = HashMap::new();
    let mut reader = BufReader::new(file);
    let mut line = Vec::new();
    loop {
        line.clear();
        match reader.read_until(b'\n', &mut line).await {
            Ok(0) => break,
            Ok(_) => {}
            Err(error) => {
                tracing::warn!(session, %error, "could not read the rest of a transcript");
                break;
            }
        }
        // A damaged line hides one record, not the rest of the transcript.
        if let Ok(record) = serde_json::from_slice::<Value>(&line)
            && record["sessionId"].as_str() == Some(session)
        {
            collect_tasks(&record, &mut calls, &mut tasks);
        }
    }
    tasks
}

fn collect_tasks(
    record: &Value,
    calls: &mut HashMap<String, BashCall>,
    tasks: &mut HashMap<String, BashCall>,
) {
    let Some(blocks) = record["message"]["content"].as_array() else {
        return;
    };
    for block in blocks {
        if let Some(call) = bash_call(block) {
            calls.insert(call.id.clone(), call);
        } else if let Some((tool_id, task_id)) = background_launch(record, block)
            && let Some(call) = calls.remove(tool_id)
        {
            tasks.insert(task_id.to_owned(), call);
        }
    }
}

/// A transcript `tool_result` block of `record` that started a background
/// command: the launching call and the task id its notifications name.
pub fn background_launch<'a>(record: &'a Value, block: &'a Value) -> Option<(&'a str, &'a str)> {
    if block["type"].as_str() != Some("tool_result") {
        return None;
    }
    let tool_id = block["tool_use_id"].as_str()?;
    let blocks = record["message"]["content"].as_array()?;
    let single_result = blocks
        .iter()
        .filter(|block| block["type"] == "tool_result")
        .count()
        == 1;
    let record_task_id = single_result
        .then(|| record["toolUseResult"]["backgroundTaskId"].as_str())
        .flatten();
    Some((tool_id, background_result(block, record_task_id)?))
}

fn bash_call(block: &Value) -> Option<BashCall> {
    if block["type"].as_str()? != "tool_use" || block["name"].as_str()? != "Bash" {
        return None;
    }
    let input = &block["input"];
    let command = input["command"].as_str()?.trim();
    if command.is_empty() {
        return None;
    }
    Some(BashCall {
        id: block["id"].as_str()?.to_owned(),
        command: command.to_owned(),
        description: input["description"]
            .as_str()
            .unwrap_or("")
            .trim()
            .to_owned(),
    })
}

fn background_result<'a>(block: &'a Value, record_task_id: Option<&'a str>) -> Option<&'a str> {
    if block["is_error"].as_bool() == Some(true) {
        return None;
    }
    let content = &block["content"];
    content
        .as_str()
        .and_then(background_id)
        .or_else(|| {
            content.as_array()?.iter().find_map(|part| {
                (part["type"].as_str()? == "text")
                    .then(|| part["text"].as_str().and_then(background_id))
                    .flatten()
            })
        })
        .or(record_task_id)
}

fn background_id(text: &str) -> Option<&str> {
    let (id, _) = text
        .strip_prefix("Command running in background with ID: ")?
        .split_once(". Output is being written to: ")?;
    Some(id)
}
