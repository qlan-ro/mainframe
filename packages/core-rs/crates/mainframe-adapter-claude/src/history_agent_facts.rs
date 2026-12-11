use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use mainframe_types::chat::{ChatMessage, MessageContent, MessageContentNode};
use serde_json::{Value, json};

#[path = "history_agent_preview.rs"]
pub(super) mod preview;

#[derive(Clone, Default)]
pub(crate) struct AgentFacts {
    results: HashMap<String, Value>,
    /// Each resuming `SendMessage` call's agent and round (from 1, in the
    /// order the agent's resumes came).
    resumes: HashMap<String, (String, usize)>,
    /// When each `SendMessage` call was made, by call id.
    sent_at: HashMap<String, String>,
    notifications: HashMap<String, Value>,
}

fn terminal(status: &str) -> Option<&'static str> {
    match status {
        "completed" | "success" => Some("completed"),
        "failed" | "error" => Some("failed"),
        "stopped" | "cancelled" | "canceled" => Some("stopped"),
        _ => None,
    }
}

impl AgentFacts {
    pub(crate) fn observe(&mut self, entry: &Value) {
        if let Some((id, fact)) = notification(entry) {
            self.notifications.insert(id.to_owned(), fact);
        }
        if entry["type"] == "assistant"
            && let Some(at) = entry["timestamp"].as_str()
            && let Some(blocks) = entry.pointer("/message/content").and_then(Value::as_array)
        {
            for block in blocks.iter().filter(|b| b["name"] == "SendMessage") {
                if let Some(id) = block["id"].as_str() {
                    self.sent_at.insert(id.to_owned(), at.to_owned());
                }
            }
        }
        let Some(result) = crate::history_subagents::tool_use_result(entry) else {
            return;
        };
        let Some(blocks) = entry.pointer("/message/content").and_then(Value::as_array) else {
            return;
        };
        for block in blocks {
            if block["type"] == "tool_result"
                && let Some(id) = block["tool_use_id"].as_str()
            {
                if result["success"] == true
                    && let Some(agent) = result["resumedAgentId"]
                        .as_str()
                        .filter(|id| !id.is_empty())
                {
                    self.resume(id, agent);
                }
                let status = result["status"].as_str().and_then(terminal);
                if status.is_some() || result["totalDurationMs"].is_u64() {
                    self.results.insert(
                        id.to_owned(),
                        json!({
                            "status": status.unwrap_or("completed"),
                            "durationMs": result["totalDurationMs"],
                            "toolUseCount": result["totalToolUseCount"],
                            "tokens": result["totalTokens"],
                            "summary": result["summary"],
                            "source": "result"
                        }),
                    );
                }
            }
        }
    }

    /// A `SendMessage` call that resumed an agent: that agent, what a
    /// notification said of the round, else an unknown status, and the
    /// round's number in the agent's transcript (`round`, from 1; #467).
    pub(crate) fn send_fact(&self, call: &str) -> Option<Value> {
        let (agent, round) = self.resumes.get(call)?;
        let mut fact = self
            .notifications
            .get(call)
            .cloned()
            .unwrap_or_else(|| json!({"status":"unknown"}));
        fact["nativeAgentId"] = json!(agent);
        fact["round"] = json!(round);
        Some(fact)
    }

    /// Whether a `SendMessage` call resumed `agent`.
    pub(crate) fn resumed(&self, agent: &str) -> bool {
        self.resumes.values().any(|(resumed, _)| resumed == agent)
    }

    /// What a result or notification said of `call`, the result first: the
    /// precedence `apply` uses, for the live stream (`live_agent_facts.rs`).
    pub(crate) fn fact(&self, call: &str) -> Option<Value> {
        self.results
            .get(call)
            .or_else(|| self.notifications.get(call))
            .cloned()
    }

    pub(super) fn apply(
        &self,
        messages: &mut [ChatMessage],
        agents: &HashMap<String, String>,
        files: &std::collections::HashSet<String>,
    ) {
        self.apply_with(messages, agents, Some(files));
    }

    pub(super) fn apply_child(
        &self,
        messages: &mut [ChatMessage],
        agents: &HashMap<String, String>,
    ) {
        self.apply_with(messages, agents, None);
    }

    fn fact_for_call(
        &self,
        id: &str,
        name: &str,
        native_id: Option<&str>,
        path: Option<&str>,
        nested: bool,
    ) -> Option<Value> {
        if name == "SendMessage" {
            return self.send_fact(id);
        }
        if !matches!(name, "Agent" | "Task") {
            return None;
        }
        let mut fact = self
            .results
            .get(id)
            .or_else(|| self.notifications.get(id))
            .cloned()
            .or_else(|| tail(path?))
            .unwrap_or_else(|| json!({"status":"unknown"}));
        if native_id.is_some() || nested {
            fact["nativeAgentId"] = json!(native_id);
        }
        if native_id.is_some_and(|agent| self.resumed(agent)) {
            fact["hasResume"] = json!(true);
        }
        Some(fact)
    }

    fn apply_with(
        &self,
        messages: &mut [ChatMessage],
        agents: &HashMap<String, String>,
        files: Option<&std::collections::HashSet<String>>,
    ) {
        let paths: HashMap<_, _> = files
            .into_iter()
            .flatten()
            .filter_map(|file| {
                let agent = Path::new(file)
                    .file_stem()?
                    .to_str()?
                    .strip_prefix("agent-")?;
                Some((agents.get(agent)?.as_str(), file))
            })
            .collect();
        let native_ids: HashMap<_, _> = agents.iter().map(|(agent, call)| (call, agent)).collect();
        for message in messages {
            let facts: HashMap<_, _> = message
                .content
                .iter()
                .filter_map(|block| {
                    let MessageContent::Node(MessageContentNode::ToolUse {
                        id,
                        name,
                        parent_tool_use_id: None,
                        ..
                    }) = block
                    else {
                        return None;
                    };
                    self.fact_for_call(
                        id,
                        name,
                        native_ids.get(id).map(|agent| agent.as_str()),
                        paths.get(id.as_str()).map(|file| file.as_str()),
                        files.is_none(),
                    )
                    .map(|fact| (id, fact))
                })
                .collect();
            if !facts.is_empty() {
                message
                    .metadata
                    .get_or_insert_with(HashMap::new)
                    .insert("subagentFacts".into(), json!(facts));
            }
        }
    }
}

fn notification(entry: &Value) -> Option<(&str, Value)> {
    if entry["subtype"] == "task_notification" {
        let id = entry["tool_use_id"].as_str()?;
        let status = terminal(entry["status"].as_str()?)?;
        return Some((
            id,
            json!({
                "status":status, "summary":entry["summary"], "source":"notification",
                "durationMs":entry["usage"]["duration_ms"],
                "tokens":entry["usage"]["total_tokens"], "toolUseCount":entry["usage"]["tool_uses"]
            }),
        ));
    }
    let content = entry.pointer("/message/content")?;
    let text = content
        .as_str()
        .or_else(|| content.pointer("/0/text")?.as_str())?;
    let payload = text
        .trim()
        .strip_prefix("<task-notification>")?
        .strip_suffix("</task-notification>")?;
    let tag = |name: &str| {
        let (_, body) = payload.split_once(&format!("<{name}>"))?;
        Some(body.split_once(&format!("</{name}>"))?.0.trim())
    };
    let id = tag("tool-use-id")?;
    let status = terminal(tag("status")?)?;
    Some((
        id,
        json!({"status":status,"summary":tag("summary"),"source":"notification"}),
    ))
}

fn tail(path: &str) -> Option<Value> {
    const MAX: u64 = 1024 * 1024;
    let mut file = std::fs::File::open(path).ok()?;
    let length = file.metadata().ok()?.len();
    let mut window = 64 * 1024;
    loop {
        let start = length.saturating_sub(window);
        file.seek(SeekFrom::Start(start)).ok()?;
        let mut bytes = Vec::new();
        (&mut file)
            .take(length - start)
            .read_to_end(&mut bytes)
            .ok()?;
        let mut records = bytes.split(|byte| *byte == b'\n');
        if start != 0 {
            records.next();
        }
        for line in records.rev() {
            let Ok(record) = serde_json::from_slice::<Value>(line) else {
                continue;
            };
            return tail_fact(&record);
        }
        if start == 0 || window == MAX {
            return None;
        }
        window *= 2;
    }
}

fn tail_fact(record: &Value) -> Option<Value> {
    if record["type"] == "result" {
        return Some(json!({
            "source":"tail",
            "status":if record["is_error"] == true { "failed" } else { terminal(record["subtype"].as_str()?)? },
            "summary":record["result"],
            "durationMs":record["duration_ms"]
        }));
    }
    if record["type"] != "assistant"
        || record.pointer("/message/stop_reason")?.as_str()? != "end_turn"
    {
        return None;
    }
    let blocks = record.pointer("/message/content")?.as_array()?;
    let summary = blocks
        .iter()
        .rev()
        .find_map(|block| block["text"].as_str())?;
    Some(json!({"status":"completed","summary":summary,"source":"tail"}))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn message(calls: &[(&str, &str)]) -> ChatMessage {
        let calls = calls
            .iter()
            .map(|(id, name)| json!({"type": "tool_use", "id": id, "name": name, "input": {}}));
        serde_json::from_value(json!({
            "id": "message", "chatId": "session", "type": "assistant", "timestamp": "",
            "content": calls.collect::<Vec<_>>()
        }))
        .unwrap()
    }

    fn result(id: &str, key: &str, result: Value) -> Value {
        json!({"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": id}]}, key: result})
    }

    #[test]
    fn prefers_final_result_then_notification_then_tail() {
        let mut facts = AgentFacts::default();
        let finished = json!({"status": "completed", "totalDurationMs": 12});
        facts.observe(&result("camel", "toolUseResult", finished.clone()));
        facts.observe(&result("snake", "tool_use_result", finished));
        let launched = json!({"status": "async_launched", "agentId": "unused"});
        facts.observe(&result("notified", "toolUseResult", launched));
        for id in ["camel", "snake", "notified"] {
            facts.observe(&json!({"type": "user", "message": {"content": format!(
                "<task-notification><tool-use-id>{id}</tool-use-id><status>failed</status><summary>Fixture</summary></task-notification>"
            )}}));
        }
        let dir = tempfile::tempdir().unwrap();
        let child = |agent: &str, summary: &str| {
            let path = dir.path().join(format!("agent-{agent}.jsonl"));
            let record = json!({"type": "result", "subtype": "success", "duration_ms": 42, "result": summary});
            std::fs::write(&path, format!("{{}}\n{record}\n")).unwrap();
            path.to_string_lossy().into_owned()
        };
        let summary = "x".repeat(70 * 1024);
        let files = [
            child("read", &summary),
            child("huge", &"x".repeat(1024 * 1024)),
        ];
        let agents = ["read", "huge"].map(|id| (id.to_string(), id.to_string()));
        let calls = ["camel", "snake", "notified", "read", "huge", "unknown"];
        let mut message = message(&calls.map(|id| (id, "Agent")));
        facts.apply(
            std::slice::from_mut(&mut message),
            &agents.into(),
            &files.into(),
        );
        let finished = json!({
            "status": "completed", "durationMs": 12, "toolUseCount": null, "tokens": null,
            "summary": null, "source": "result"
        });
        assert_eq!(
            message.metadata.unwrap()["subagentFacts"],
            json!({
                "camel": finished, "snake": finished,
                "notified": {"status": "failed", "summary": "Fixture", "source": "notification"},
                "read": {"status": "completed", "durationMs": 42, "summary": summary, "source": "tail", "nativeAgentId": "read"},
                "huge": {"status": "unknown", "nativeAgentId": "huge"},
                "unknown": {"status": "unknown"}
            })
        );
    }

    /// #467: each resume's card names its round in the agent's transcript.
    #[test]
    fn a_resume_names_its_agent_and_its_round() {
        let mut facts = AgentFacts::default();
        for (call, agent) in [("s1", "a"), ("s2", "b"), ("s3", "a"), ("s1", "a")] {
            let resumed = json!({"success": true, "resumedAgentId": agent});
            facts.observe(&result(call, "toolUseResult", resumed));
        }
        let resumes = ["s1", "s2", "s3"].map(|id| (id, "SendMessage"));
        let mut message = message(&[&[("original", "Agent")], &resumes[..]].concat());
        let agents = HashMap::from([("a".to_string(), "original".to_string())]);
        facts.apply_child(std::slice::from_mut(&mut message), &agents);
        assert_eq!(
            message.metadata.unwrap()["subagentFacts"],
            json!({
                "original": {"status": "unknown", "nativeAgentId": "a", "hasResume": true},
                "s1": {"status": "unknown", "nativeAgentId": "a", "round": 1},
                "s2": {"status": "unknown", "nativeAgentId": "b", "round": 1},
                "s3": {"status": "unknown", "nativeAgentId": "a", "round": 2}
            })
        );
    }
}
