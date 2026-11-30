//! The Claude parity scenarios: each recording run live and from history.
#![allow(dead_code, reason = "Each parity test binary uses a subset")]

use mainframe_types::display::DisplayMessage;
use serde_json::{Value, json};

use super::claude_runs::{lines, run_history, run_live, whole_chain};

const GOLDEN: &str = include_str!("../fixtures/golden-session-with-tool-calls.jsonl");
const GOLDEN_SESSION: &str = "9d21c142-41f1-4474-a69e-926bea77010d";
const PROMPT_GROUPS: &str =
    include_str!("../../../mainframe-adapter-claude/src/__fixtures__/hidden-prompt-groups.jsonl");
const PROMPT_GROUPS_SESSION: &str = "s-prompt-groups";
const SUBAGENT_PARENT: &str = include_str!("../fixtures/turn-parity/claude-subagent.parent.jsonl");
const SUBAGENT_CHILD: &str =
    include_str!("../fixtures/turn-parity/claude-subagent.agent-a7c1f0d2.jsonl");
const SUBAGENT_SESSION: &str = "7a3c0e52-4f1b-4d2a-9e61-0c5b9d2a4f17";
pub const SUBAGENT_TASK: &str = "toolu_task_1";

pub async fn golden() -> (Vec<DisplayMessage>, Vec<DisplayMessage>) {
    let live = run_live(&lines(GOLDEN));
    let history = run_history(GOLDEN_SESSION, &whole_chain(GOLDEN), &[]).await;
    (live, history)
}

/// The live stream of the sub-agent fixture: the parent's lines, with the
/// child's lines (tagged `parent_tool_use_id`, as stream-json delivers them)
/// arriving between the Task call and its result.
fn subagent_stream(child: &str) -> Vec<Value> {
    let parent = lines(SUBAGENT_PARENT);
    let child: Vec<Value> = lines(child)
        .into_iter()
        .map(|mut e| {
            let obj = e.as_object_mut().unwrap();
            obj.remove("isSidechain");
            obj.remove("agentId");
            obj.insert("parent_tool_use_id".into(), json!(SUBAGENT_TASK));
            if obj["type"] == "user"
                && let Some(text) = obj["message"]["content"].as_str().map(str::to_string)
            {
                obj["message"]["content"] = json!([{ "type": "text", "text": text }]);
            }
            e
        })
        .collect();
    let task_result = parent
        .iter()
        .position(|e| e["toolUseResult"]["agentId"].is_string())
        .unwrap();
    let mut stream = parent[..task_result].to_vec();
    stream.extend(child);
    stream.extend(parent[task_result..].iter().cloned());
    stream
}

pub async fn subagent() -> (Vec<DisplayMessage>, Vec<DisplayMessage>) {
    subagent_with(SUBAGENT_CHILD).await
}

/// The sub-agent fixture's parent with `child` as the agent's transcript,
/// live and from history.
pub async fn subagent_with(child: &str) -> (Vec<DisplayMessage>, Vec<DisplayMessage>) {
    let live = run_live(&subagent_stream(child));
    let history = run_history(SUBAGENT_SESSION, SUBAGENT_PARENT, &[("a7c1f0d2", child)]).await;
    (live, history)
}

/// One prompt answered with tool calls, then a background task's
/// `<task-notification>` that the CLI injects as a hidden prompt and the
/// agent's reply to it: the realistic slice of the adversarial
/// `hidden-prompt-groups.jsonl` (its later lines are orphans, cycles and a
/// truncated record no live stream produces).
fn background_reply_transcript() -> Vec<Value> {
    const KEEP: &[&str] = &["u1", "a1", "a2", "a3", "r1", "r2", "a4", "tn1", "prog1"];
    PROMPT_GROUPS
        .lines()
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .filter(|e| e["uuid"].as_str().is_some_and(|u| KEEP.contains(&u)))
        .map(|mut e| {
            if e["uuid"] == "prog1" {
                e["parentUuid"] = json!("tn1");
            }
            e
        })
        .collect()
}

pub async fn prompt_groups() -> (Vec<DisplayMessage>, Vec<DisplayMessage>) {
    let stream = background_reply_transcript();
    let transcript: String = stream
        .iter()
        .map(|e| format!("{}\n", serde_json::to_string(e).unwrap()))
        .collect();
    let live = run_live(&stream);
    let history = run_history(PROMPT_GROUPS_SESSION, &transcript, &[]).await;
    (live, history)
}

const RESUME_PARENT: &str = include_str!("../fixtures/turn-parity/claude-resume.parent.jsonl");
const RESUME_CHILD: &str =
    include_str!("../fixtures/turn-parity/claude-resume.agent-a5e1b2c3.jsonl");
const RESUME_SESSION: &str = "5b8e2d41-7c3a-4f60-9d12-3e4f5a6b7c8d";
const RESUME_AGENT: &str = "a5e1b2c3";
pub const RESUME_LAUNCH: &str = "toolu_agent_r1";
pub const RESUME_SEND: &str = "toolu_send_r1";

/// The `system` task event the CLI brackets each round of a foreground agent
/// with: the agent's task id and the call that ran the round.
fn task_event(subtype: &str, call: &str) -> Value {
    json!({"type": "system", "subtype": subtype, "task_id": RESUME_AGENT,
        "tool_use_id": call, "task_type": "local_agent", "status": "completed",
        "description": "List the files", "sessionId": RESUME_SESSION})
}

/// A child record as stdout delivers it: tagged with the agent and with the
/// launching call, the original `parent_tool_use_id` a resumed round keeps
/// (CLAUDE-EVT-09).
fn child_event(mut entry: Value) -> Value {
    let obj = entry.as_object_mut().unwrap();
    obj.remove("isSidechain");
    let agent = obj.remove("agentId").unwrap();
    obj.insert("agent_id".into(), agent);
    obj.insert("parent_tool_use_id".into(), json!(RESUME_LAUNCH));
    if let Some(text) = obj["message"]["content"].as_str().map(str::to_string) {
        obj["message"]["content"] = json!([{ "type": "text", "text": text }]);
    }
    entry
}

/// The live stream of the resume fixture: the launch round between its task
/// events, before the Agent call's result; then `SendMessage` and its
/// acknowledgement, the round it resumed between its own task events, and the
/// `<task-notification>` the CLI then hands the parent.
fn resume_stream() -> Vec<Value> {
    let parent = lines(RESUME_PARENT);
    let child: Vec<Value> = lines(RESUME_CHILD).into_iter().map(child_event).collect();
    let resumed = child
        .iter()
        .position(|e| e["origin"]["kind"] == "coordinator")
        .unwrap();
    let mut stream = parent[..2].to_vec();
    stream.push(task_event("task_started", RESUME_LAUNCH));
    stream.extend(child[..resumed].iter().cloned());
    stream.push(task_event("task_notification", RESUME_LAUNCH));
    stream.extend(parent[2..5].iter().cloned());
    stream.push(task_event("task_started", RESUME_SEND));
    stream.extend(child[resumed..].iter().cloned());
    stream.push(task_event("task_notification", RESUME_SEND));
    stream.extend(parent[5..].iter().cloned());
    stream
}

pub async fn resume() -> (Vec<DisplayMessage>, Vec<DisplayMessage>) {
    let live = run_live(&resume_stream());
    let history = run_history(
        RESUME_SESSION,
        RESUME_PARENT,
        &[(RESUME_AGENT, RESUME_CHILD)],
    )
    .await;
    (live, history)
}
