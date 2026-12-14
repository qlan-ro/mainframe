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
use crate::chat_surface::ChatSurfaceEvent;

impl ChatShared {
    /// The ids of `requests` that come from work running apart from the turn.
    fn apart_requests(&self, chat_id: &str, requests: &[ControlRequest]) -> HashSet<String> {
        if requests.is_empty() {
            return HashSet::new();
        }
        let launches: HashSet<String> = self
            .deps
            .tracker_list_live(chat_id)
            .into_iter()
            .filter(|task| !task.foreground)
            .map(|task| task.tool_use_id)
            .collect();
        if launches.is_empty() {
            return HashSet::new();
        }
        let messages = self.messages.lock_recover();
        let parents = messages.get(chat_id).map(|history| parent_calls(history));
        let parents = parents.unwrap_or_default();
        requests
            .iter()
            .filter(|request| launched_by(&parents, &request.tool_use_id, &launches))
            .map(|request| request.request_id.clone())
            .collect()
    }

    /// The ids of the requests waiting on `chat_id` that its turn waits on.
    /// One raised after this read is not among them.
    pub(crate) fn turn_requests(&self, chat_id: &str) -> HashSet<String> {
        let pending = self.permissions.lock_recover().pending(chat_id);
        let apart = self.apart_requests(chat_id, &pending);
        let ids = pending.into_iter().map(|request| request.request_id);
        ids.filter(|id| !apart.contains(id)).collect()
    }

    pub(crate) fn runs_apart(&self, chat_id: &str, request: &ControlRequest) -> bool {
        !self
            .apart_requests(chat_id, std::slice::from_ref(request))
            .is_empty()
    }

    /// `request` raised as the chat's gate, marked when the turn does not
    /// wait on it.
    pub(crate) fn gate_raised(&self, chat_id: &str, request: ControlRequest) -> ChatSurfaceEvent {
        ChatSurfaceEvent::GateRaised {
            chat_id: chat_id.to_owned(),
            background: self.runs_apart(chat_id, &request),
            request,
        }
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

/// Whether `call` is nested, at any depth, under one of `launches`.
fn launched_by(parents: &HashMap<&str, &str>, call: &str, launches: &HashSet<String>) -> bool {
    let mut current = call;
    // Bounded by the number of links, so a malformed cycle cannot spin.
    for _ in 0..parents.len() {
        let Some(&parent) = parents.get(current) else {
            return false;
        };
        if launches.contains(parent) {
            return true;
        }
        current = parent;
    }
    false
}

impl super::ChatManager {
    /// Whether the waiting `request` comes from work that runs apart from the
    /// chat's turn, so the turn does not wait on it.
    pub fn gate_runs_apart(&self, chat_id: &str, request: &ControlRequest) -> bool {
        self.shared.runs_apart(chat_id, request)
    }
}
