use std::collections::{HashMap, HashSet, VecDeque};

use mainframe_types::adapter::ControlRequest;
use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode};
use mainframe_types::content::LeafContent;

/// Per-chat cap on remembered cancelled request ids: far more than a racing
/// in-flight answer could ever need to outlive.
const CANCELLED_MEMORY: usize = 32;

const RESTORED_PREFIX: &str = "restored-";

/// Whether `request_id` names a request restored from history, not one a live
/// session raised.
pub fn is_restored(request_id: &str) -> bool {
    request_id.starts_with(RESTORED_PREFIX)
}

/// Per chat: the requests waiting on the user, oldest first, which of them
/// clients were shown, and the interrupted flag. Which waiting request is
/// shown next is the chat's decision (`ChatShared::raise_due`), since it
/// depends on the work each request comes from.
#[derive(Default)]
pub struct PermissionManager {
    pending_permissions: HashMap<String, VecDeque<ControlRequest>>,
    /// Requests clients were shown that are still open: waiting, or held by
    /// a Stop in flight.
    raised: HashMap<String, HashSet<String>>,
    interrupted_chats: HashSet<String>,
    cancelled_requests: HashMap<String, VecDeque<String>>,
    /// Requests a Stop in flight took: neither answerable nor settled yet.
    stopping: HashMap<String, HashSet<String>>,
}

/// Result of `PermissionManager::cancel`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CancelOutcome {
    /// The request was waiting.
    Waiting,
    /// A Stop in flight held the request.
    Held,
    /// No request with that id is pending on this chat.
    Unknown,
}

impl PermissionManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub(crate) fn has_pending(&self, chat_id: &str) -> bool {
        self.pending_permissions
            .get(chat_id)
            .is_some_and(|q| !q.is_empty())
    }

    /// Whether clients were shown `request_id` and it is still open.
    pub(crate) fn is_raised(&self, chat_id: &str, request_id: &str) -> bool {
        self.raised
            .get(chat_id)
            .is_some_and(|ids| ids.contains(request_id))
    }

    /// The waiting requests clients were shown, oldest first.
    pub(crate) fn raised(&self, chat_id: &str) -> Vec<ControlRequest> {
        let queue = self.pending_permissions.get(chat_id).into_iter().flatten();
        queue
            .filter(|request| self.is_raised(chat_id, &request.request_id))
            .cloned()
            .collect()
    }

    /// Record that clients are shown `request_id`. False when it no longer
    /// waits or was shown already, so each request is raised once.
    pub(crate) fn mark_raised(&mut self, chat_id: &str, request_id: &str) -> bool {
        let waits = self
            .pending_permissions
            .get(chat_id)
            .is_some_and(|queue| queue.iter().any(|r| r.request_id == request_id));
        waits
            && self
                .raised
                .entry(chat_id.to_string())
                .or_default()
                .insert(request_id.to_string())
    }

    fn unraise(&mut self, chat_id: &str, request_id: &str) {
        if let Some(ids) = self.raised.get_mut(chat_id) {
            ids.remove(request_id);
            if ids.is_empty() {
                self.raised.remove(chat_id);
            }
        }
    }

    pub fn clear(&mut self, chat_id: &str) {
        self.pending_permissions.remove(chat_id);
        self.raised.remove(chat_id);
        self.interrupted_chats.remove(chat_id);
    }

    /// Remove a pending request by id (`control_cancel_request`). Never takes a
    /// restored request: no session raised it.
    pub fn cancel(&mut self, chat_id: &str, request_id: &str) -> CancelOutcome {
        if is_restored(request_id) {
            return CancelOutcome::Unknown;
        }
        let outcome = if self.take_stopping(chat_id, request_id) {
            CancelOutcome::Held
        } else if self.take(chat_id, request_id) {
            CancelOutcome::Waiting
        } else {
            return CancelOutcome::Unknown;
        };
        self.unraise(chat_id, request_id);
        self.remember_cancelled(chat_id, request_id);
        outcome
    }

    /// The request was answered, so it no longer waits. False when nothing
    /// waited under that id, e.g. a concurrent cancel took it first.
    pub(crate) fn answered(&mut self, chat_id: &str, request_id: &str) -> bool {
        let taken = self.take(chat_id, request_id);
        self.unraise(chat_id, request_id);
        taken
    }

    fn take(&mut self, chat_id: &str, request_id: &str) -> bool {
        let Some(queue) = self.pending_permissions.get_mut(chat_id) else {
            return false;
        };
        let Some(idx) = queue.iter().position(|r| r.request_id == request_id) else {
            return false;
        };
        queue.remove(idx);
        if queue.is_empty() {
            self.pending_permissions.remove(chat_id);
        }
        true
    }

    fn remember_cancelled(&mut self, chat_id: &str, request_id: &str) {
        let ring = self
            .cancelled_requests
            .entry(chat_id.to_string())
            .or_default();
        ring.push_back(request_id.to_string());
        while ring.len() > CANCELLED_MEMORY {
            ring.pop_front();
        }
    }

    /// Whether `request_id` was cancelled on `chat_id` and is still remembered.
    /// Never a restored request: its id returns when history restores it again.
    pub fn was_cancelled(&self, chat_id: &str, request_id: &str) -> bool {
        if is_restored(request_id) {
            return false;
        }
        self.cancelled_requests
            .get(chat_id)
            .is_some_and(|ring| ring.iter().any(|id| id == request_id))
    }

    /// Permanent per-chat teardown only (e.g. project removal): clears the pending
    /// queue AND drops its cancelled-id tombstones. An interrupt or archive must
    /// keep using `clear`, not this, so the remembered cancelled ids still reject
    /// a late answer.
    pub fn forget(&mut self, chat_id: &str) {
        self.clear(chat_id);
        self.cancelled_requests.remove(chat_id);
        self.stopping.remove(chat_id);
    }

    /// Queue a request behind those already waiting. It is not shown until
    /// the chat raises it.
    pub fn enqueue(&mut self, chat_id: &str, request: ControlRequest) {
        let queue = self
            .pending_permissions
            .entry(chat_id.to_string())
            .or_default();
        queue.push_back(request);
    }

    /// True when the chat was not marked already.
    pub fn mark_interrupted(&mut self, chat_id: &str) -> bool {
        self.interrupted_chats.insert(chat_id.to_string())
    }

    /// Whether a Stop is pending for the chat, without consuming it.
    pub(crate) fn is_interrupted(&self, chat_id: &str) -> bool {
        self.interrupted_chats.contains(chat_id)
    }

    pub(crate) fn clear_interrupted(&mut self, chat_id: &str) -> bool {
        self.interrupted_chats.remove(chat_id)
    }

    /// A request found unanswered in the history of a chat with no live
    /// session is shown as it was, under an id of its own.
    pub(crate) fn restore_pending_permission(&mut self, chat_id: &str, messages: &[ChatMessage]) {
        if self.has_pending(chat_id) {
            return;
        }
        let Some((name, id, input)) = unanswered_tool_call(messages) else {
            return;
        };
        // A tool call id is unique only within its session.
        let request_id = format!("{RESTORED_PREFIX}{chat_id}-{id}");
        let restored = ControlRequest {
            request_id: request_id.clone(),
            tool_name: name.to_string(),
            tool_use_id: id.to_string(),
            input: input.clone(),
            suggestions: Vec::new(),
            decision_reason: None,
            options: None,
        };
        self.enqueue(chat_id, restored);
        self.mark_raised(chat_id, &request_id);
    }
}

mod stop;
pub(crate) use stop::Withdrawal;

#[cfg(test)]
mod cancel_tests;
#[cfg(test)]
mod stop_tests;

type ToolCall<'a> = (
    &'a str,
    &'a str,
    &'a std::collections::HashMap<String, serde_json::Value>,
);

/// The newest top-level tool call of the last turn that no result answered,
/// unless it is a question.
fn unanswered_tool_call(messages: &[ChatMessage]) -> Option<ToolCall<'_>> {
    let mut answered_tool_use_ids: HashSet<&str> = HashSet::new();
    for msg in messages.iter().rev() {
        if ends_permission_search(msg) {
            return None;
        }
        for block in &msg.content {
            match block {
                MessageContent::Node(MessageContentNode::ToolResult {
                    tool_use_id,
                    content,
                    is_error,
                    ..
                }) => {
                    let is_permission_failure =
                        *is_error && content.contains("permission request failed");
                    if !is_permission_failure {
                        answered_tool_use_ids.insert(tool_use_id);
                    }
                }
                MessageContent::Node(MessageContentNode::ToolUse {
                    id,
                    name,
                    input,
                    parent_tool_use_id: None,
                    ..
                }) => {
                    let open =
                        name != "AskUserQuestion" && !answered_tool_use_ids.contains(id.as_str());
                    return open.then_some((name.as_str(), id.as_str(), input));
                }
                _ => {}
            }
        }
    }
    None
}

fn ends_permission_search(msg: &ChatMessage) -> bool {
    let has_user_text = msg.r#type == ChatMessageType::User
        && msg
            .content
            .iter()
            .any(|b| matches!(b, MessageContent::Leaf(LeafContent::Text { .. })));

    if has_user_text {
        return true;
    }

    if msg.r#type == ChatMessageType::Assistant
        && !msg
            .content
            .iter()
            .any(|b| matches!(b, MessageContent::Node(MessageContentNode::ToolUse { .. })))
    {
        return true;
    }

    false
}
