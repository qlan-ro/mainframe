use std::collections::{HashMap, HashSet, VecDeque};

use mainframe_types::adapter::ControlRequest;
use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode};
use mainframe_types::content::LeafContent;

/// Per-chat cap on remembered cancelled request ids: far more than a racing
/// in-flight answer could ever need to outlive.
const CANCELLED_MEMORY: usize = 32;

/// Per-chat FIFO of pending permission requests + the interrupted flag.
///
/// Both are tracked per chat; the queue's front is the active request. The
/// multi-`control_request`-per-turn FIFO is load-bearing (a chat can hold
/// several queued permission prompts; the front is answered first).
#[derive(Default)]
pub struct PermissionManager {
    pending_permissions: HashMap<String, VecDeque<ControlRequest>>,
    interrupted_chats: HashSet<String>,
    cancelled_requests: HashMap<String, VecDeque<String>>,
    /// Requests a Stop in flight took: neither answerable nor settled yet.
    stopping: HashMap<String, HashSet<String>>,
}

/// Result of `PermissionManager::cancel`.
#[derive(Debug, Clone, PartialEq)]
pub enum CancelOutcome {
    /// The active (front) request was removed; `next` is the promoted request.
    Front { next: Option<ControlRequest> },
    /// A request that was not the active one (queued behind it, or held by a
    /// Stop in flight) was removed; the front is unchanged.
    Queued,
    /// No request with that id is pending on this chat.
    Unknown,
}

impl PermissionManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub(crate) fn get_pending(&self, chat_id: &str) -> Option<&ControlRequest> {
        self.pending_permissions
            .get(chat_id)
            .and_then(|q| q.front())
    }

    pub(crate) fn has_pending(&self, chat_id: &str) -> bool {
        self.pending_permissions
            .get(chat_id)
            .is_some_and(|q| !q.is_empty())
    }

    pub(crate) fn matches_pending(&self, chat_id: &str, request_id: &str) -> bool {
        self.pending_permissions
            .get(chat_id)
            .and_then(|q| q.front())
            .is_some_and(|front| front.request_id == request_id)
    }

    pub fn clear(&mut self, chat_id: &str) {
        self.pending_permissions.remove(chat_id);
        self.interrupted_chats.remove(chat_id);
    }

    /// Remove a pending request by id (`control_cancel_request`). Never matches an
    /// empty id, so a `restore_pending_permission` placeholder can't be cancelled.
    pub fn cancel(&mut self, chat_id: &str, request_id: &str) -> CancelOutcome {
        if request_id.is_empty() {
            return CancelOutcome::Unknown;
        }
        if self.take_stopping(chat_id, request_id) {
            self.remember_cancelled(chat_id, request_id);
            return CancelOutcome::Queued;
        }
        let Some(queue) = self.pending_permissions.get_mut(chat_id) else {
            return CancelOutcome::Unknown;
        };
        let Some(idx) = queue.iter().position(|r| r.request_id == request_id) else {
            return CancelOutcome::Unknown;
        };
        queue.remove(idx);
        if queue.is_empty() {
            self.pending_permissions.remove(chat_id);
        }
        self.remember_cancelled(chat_id, request_id);

        if idx == 0 {
            CancelOutcome::Front {
                next: self.get_pending(chat_id).cloned(),
            }
        } else {
            CancelOutcome::Queued
        }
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
    pub fn was_cancelled(&self, chat_id: &str, request_id: &str) -> bool {
        if request_id.is_empty() {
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

    /// Enqueue a request; returns true when it becomes the active (front) request.
    pub fn enqueue(&mut self, chat_id: &str, request: ControlRequest) -> bool {
        let queue = self
            .pending_permissions
            .entry(chat_id.to_string())
            .or_default();
        queue.push_back(request);
        queue.len() == 1
    }

    /// Drop the front request only if it still matches `request_id`; returns the
    /// new front, or `None` when the queue empties or the front no longer matches.
    ///
    /// The mismatch case means a concurrent `cancel` already popped this same
    /// front and promoted + emitted a different request while the answer for it
    /// was in flight; shifting again here would silently drop that promoted
    /// request from the queue. Plain equality also covers the
    /// `restore_pending_permission` placeholder (`request_id == ""`) answered
    /// with an equally empty id, so no separate empty-id case is needed.
    pub fn shift(&mut self, chat_id: &str, request_id: &str) -> Option<ControlRequest> {
        let queue = self.pending_permissions.get_mut(chat_id)?;
        if queue
            .front()
            .is_none_or(|front| front.request_id != request_id)
        {
            return None;
        }
        queue.pop_front();
        if queue.is_empty() {
            self.pending_permissions.remove(chat_id);
            return None;
        }
        queue.front().cloned()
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

    pub(crate) fn restore_pending_permission(&mut self, chat_id: &str, messages: &[ChatMessage]) {
        if self.has_pending(chat_id) {
            return;
        }

        let mut answered_tool_use_ids: HashSet<String> = HashSet::new();
        for msg in messages.iter().rev() {
            if ends_permission_search(msg) {
                return;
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
                            answered_tool_use_ids.insert(tool_use_id.clone());
                        }
                    }
                    MessageContent::Node(MessageContentNode::ToolUse {
                        id,
                        name,
                        input,
                        parent_tool_use_id: None,
                        ..
                    }) => {
                        if name != "AskUserQuestion" && !answered_tool_use_ids.contains(id) {
                            self.pending_permissions.insert(
                                chat_id.to_string(),
                                VecDeque::from([ControlRequest {
                                    request_id: String::new(),
                                    tool_name: name.clone(),
                                    tool_use_id: id.clone(),
                                    input: input.clone(),
                                    suggestions: Vec::new(),
                                    decision_reason: None,
                                    options: None,
                                }]),
                            );
                        }
                        return;
                    }
                    _ => {}
                }
            }
        }
    }
}

mod stop;
pub(crate) use stop::Withdrawal;

#[cfg(test)]
mod cancel_tests;
#[cfg(test)]
mod stop_tests;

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
