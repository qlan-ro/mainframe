//! Which waiting requests come from work that runs apart from the turn, such
//! as a background subagent or one the user moved to the background. A
//! request does when a tool call it is nested under launched a task that the
//! chat runs apart from its turn. A workflow's agents never appear in the
//! chat's history, so while a workflow runs, a request for a call the history
//! does not hold is taken as its own. An adapter that shows none of its
//! agents' calls names the agent with the request. Such a request outlives the turn's Stop
//! and its end, and the turn does not wait on it.

use std::collections::{HashMap, HashSet};

use mainframe_types::adapter::ControlRequest;
use mainframe_types::background_task::BackgroundWorkKind;
use mainframe_types::chat::{ChatMessage, MessageContent, MessageContentNode};
use mainframe_types::sync::LockExt as _;

use super::ChatShared;

impl ChatShared {
    /// The task each of `requests` comes from, by request id, when it runs
    /// apart from the turn: the launching call of the nearest live task the
    /// chat runs apart from its turn among the calls it is nested under. The
    /// turn's own requests are absent.
    pub(super) fn task_lanes(
        &self,
        chat_id: &str,
        requests: &[ControlRequest],
    ) -> HashMap<String, String> {
        if requests.is_empty() {
            return HashMap::new();
        }
        let mut lanes = self.permissions.lock_recover().apart(chat_id);
        lanes.retain(|id, _| requests.iter().any(|request| &request.request_id == id));
        let mut apart = self.deps.tracker_list_live(chat_id);
        apart.retain(|task| !task.foreground);
        if apart.is_empty() {
            return lanes;
        }
        let launches: HashSet<&str> = apart.iter().map(|t| t.tool_use_id.as_str()).collect();
        let workflow = apart
            .iter()
            .find(|task| task.kind == BackgroundWorkKind::Workflow)
            .map(|task| task.tool_use_id.as_str());
        let messages = self.messages.lock_recover();
        let history = messages.get(chat_id).map(Vec::as_slice).unwrap_or_default();
        let parents: HashMap<&str, &str> = tool_calls(history)
            .filter_map(|(id, parent)| Some((id, parent?)))
            .collect();
        let held = |call: &str| tool_calls(history).any(|(id, _)| id == call);
        let nested = requests
            .iter()
            .filter(|request| !lanes.contains_key(&request.request_id))
            .filter_map(|request| {
                let call = request.tool_use_id.as_str();
                let launch = launched_by(&parents, call, &launches)
                    .or_else(|| workflow.filter(|_| !held(call)))?;
                Some((request.request_id.clone(), launch.to_string()))
            });
        let nested: Vec<_> = nested.collect();
        lanes.extend(nested);
        lanes
    }

    /// The ids of the requests waiting on `chat_id` that its turn waits on.
    /// One raised after this read is not among them.
    pub(crate) fn turn_requests(&self, chat_id: &str) -> HashSet<String> {
        let pending = self.permissions.lock_recover().pending(chat_id);
        let apart = self.task_lanes(chat_id, &pending);
        let ids = pending.into_iter().map(|request| request.request_id);
        ids.filter(|id| !apart.contains_key(id)).collect()
    }

    pub(crate) fn runs_apart(&self, chat_id: &str, request: &ControlRequest) -> bool {
        !self
            .task_lanes(chat_id, std::slice::from_ref(request))
            .is_empty()
    }
}

/// Every tool call in `history`, with the call it is nested under.
fn tool_calls(history: &[ChatMessage]) -> impl Iterator<Item = (&str, Option<&str>)> {
    history
        .iter()
        .flat_map(|message| &message.content)
        .filter_map(|block| match block {
            MessageContent::Node(MessageContentNode::ToolUse {
                id,
                parent_tool_use_id,
                ..
            }) => Some((id.as_str(), parent_tool_use_id.as_deref())),
            _ => None,
        })
}

/// The nearest of `launches` that `call` is nested under, at any depth.
fn launched_by<'a>(
    parents: &HashMap<&'a str, &'a str>,
    call: &str,
    launches: &HashSet<&str>,
) -> Option<&'a str> {
    let mut current = call;
    // Bounded by the number of links, so a malformed cycle cannot spin.
    for _ in 0..parents.len() {
        let &parent = parents.get(current)?;
        if launches.contains(parent) {
            return Some(parent);
        }
        current = parent;
    }
    None
}

impl super::ChatManager {
    /// Whether the waiting `request` comes from work that runs apart from the
    /// chat's turn, so the turn does not wait on it.
    pub fn gate_runs_apart(&self, chat_id: &str, request: &ControlRequest) -> bool {
        self.shared.runs_apart(chat_id, request)
    }
}
