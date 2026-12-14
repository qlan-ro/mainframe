//! Which waiting requests come from work that runs apart from the turn, such
//! as a background subagent or one the user moved to the background. A
//! request does when a tool call it is nested under launched a task that the
//! chat runs apart from its turn. Such a request outlives the turn's Stop and
//! its end, and the turn does not wait on it.

use std::collections::{HashMap, HashSet};

use mainframe_types::adapter::ControlRequest;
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
        let launches: HashSet<String> = self
            .deps
            .tracker_list_live(chat_id)
            .into_iter()
            .filter(|task| !task.foreground)
            .map(|task| task.tool_use_id)
            .collect();
        if launches.is_empty() {
            return HashMap::new();
        }
        let messages = self.messages.lock_recover();
        let parents = messages.get(chat_id).map(|history| parent_calls(history));
        let parents = parents.unwrap_or_default();
        requests
            .iter()
            .filter_map(|request| {
                let launch = launched_by(&parents, &request.tool_use_id, &launches)?;
                Some((request.request_id.clone(), launch.to_string()))
            })
            .collect()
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

/// Each nested tool call's parent call, by id.
fn parent_calls(history: &[ChatMessage]) -> HashMap<&str, &str> {
    history
        .iter()
        .flat_map(|message| &message.content)
        .filter_map(|block| match block {
            MessageContent::Node(MessageContentNode::ToolUse {
                id,
                parent_tool_use_id: Some(parent),
                ..
            }) => Some((id.as_str(), parent.as_str())),
            _ => None,
        })
        .collect()
}

/// The nearest of `launches` that `call` is nested under, at any depth.
fn launched_by<'a>(
    parents: &HashMap<&'a str, &'a str>,
    call: &str,
    launches: &HashSet<String>,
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
