use std::collections::HashMap;

use serde_json::Value;
use tokio::fs::File;
use tokio::io::{AsyncBufReadExt, BufReader};

pub(super) struct BashCall {
    pub id: String,
    pub command: String,
    pub description: String,
}

pub(super) async fn read_tasks(path: Option<&str>, session: &str) -> HashMap<String, BashCall> {
    let mut tasks = HashMap::new();
    let Some(path) = path else {
        return tasks;
    };
    let Ok(file) = File::open(path).await else {
        return tasks;
    };
    let mut calls = HashMap::new();
    let mut lines = BufReader::new(file).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        let Ok(record) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if record["sessionId"].as_str() != Some(session) {
            continue;
        }
        let Some(blocks) = record["message"]["content"].as_array() else {
            continue;
        };
        let single_result = blocks
            .iter()
            .filter(|block| block["type"] == "tool_result")
            .count()
            == 1;
        let record_task_id = single_result
            .then(|| record["toolUseResult"]["backgroundTaskId"].as_str())
            .flatten();
        for block in blocks {
            if let Some(call) = bash_call(block) {
                calls.insert(call.id.clone(), call);
            } else if block["type"].as_str() == Some("tool_result")
                && let Some(tool_id) = block["tool_use_id"].as_str()
                && let Some(call) = calls.remove(tool_id)
                && let Some(task_id) = background_result(block, record_task_id)
            {
                tasks.insert(task_id.to_owned(), call);
            }
        }
    }
    tasks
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
