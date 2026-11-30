//! A launched sub-agent's facts on the live stream (#467): status, duration,
//! tokens, tool count, summary and native agent id, read from the same
//! records and by the same rules (`history_agent_facts.rs`) as a reopened
//! chat, and stamped on the launching call's message through
//! `SessionSink::on_subagent_facts`, so the card reads the same both ways.

use std::collections::{HashMap, HashSet};

use mainframe_adapter_api::SessionSink;
use mainframe_types::sync::LockExt as _;
use serde_json::{Value, json};

use crate::history::history_agent_facts::AgentFacts;
use crate::history_subagents::capture_agent_id_mapping;
use crate::session::ClaudeSession;

#[derive(Default)]
pub(crate) struct LiveAgentFacts {
    facts: AgentFacts,
    /// Top-level Agent/Task calls this session launched.
    calls: HashSet<String>,
    /// Top-level `SendMessage` calls, which can resume a launched agent.
    sends: HashSet<String>,
    /// Native agent id → launching call, from the call's result.
    agents: HashMap<String, String>,
    sent: HashMap<String, Value>,
}

impl LiveAgentFacts {
    fn launched(&mut self, event: &Value) {
        let Some(content) = event.pointer("/message/content").and_then(Value::as_array) else {
            return;
        };
        for block in content {
            let Some(id) = block["id"].as_str().filter(|_| block["type"] == "tool_use") else {
                continue;
            };
            match block["name"].as_str() {
                Some("Agent" | "Task") => self.calls.insert(id.to_string()),
                Some("SendMessage") => self.sends.insert(id.to_string()),
                _ => false,
            };
        }
    }

    /// Facts that changed with `event`, keyed by call.
    fn observe(&mut self, event: &Value) -> Vec<(String, Value)> {
        self.facts.observe(event);
        capture_agent_id_mapping(event, &mut self.agents);
        let native: HashMap<&str, &str> = self
            .agents
            .iter()
            .map(|(agent, call)| (call.as_str(), agent.as_str()))
            .collect();
        let mut changed = Vec::new();
        let launches = self.calls.iter().filter_map(|call| {
            let mut fact = self.facts.fact(call)?;
            if let Some(agent) = native.get(call.as_str()) {
                fact["nativeAgentId"] = json!(agent);
                if self.facts.resumed(agent) {
                    fact["hasResume"] = json!(true);
                }
            }
            Some((call, fact))
        });
        let sends =
            (self.sends.iter()).filter_map(|call| Some((call, self.facts.send_fact(call)?)));
        let facts: Vec<(&String, Value)> = launches.chain(sends).collect();
        for (call, fact) in facts {
            if self.sent.get(call) != Some(&fact) {
                self.sent.insert(call.clone(), fact.clone());
                changed.push((call.clone(), fact));
            }
        }
        changed
    }
}

/// Feed one stream event; report the facts it changed.
pub(crate) fn observe(session: &ClaudeSession, event: &Value, sink: &dyn SessionSink) {
    let child = event
        .get("parent_tool_use_id")
        .and_then(Value::as_str)
        .is_some_and(|s| !s.is_empty());
    if child {
        return;
    }
    let changed = {
        let mut state = session.state.lock_recover();
        match event.get("type").and_then(Value::as_str) {
            Some("assistant") => {
                state.agent_facts.launched(event);
                return;
            }
            Some("user" | "system") => state.agent_facts.observe(event),
            _ => return,
        }
    };
    for (call, fact) in changed {
        sink.on_subagent_facts(&call, fact);
    }
}
