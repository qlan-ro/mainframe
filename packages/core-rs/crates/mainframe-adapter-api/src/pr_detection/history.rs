//! Adapter-neutral cold-load rescan: walk a chat's loaded history and classify
//! PR-create commands and their results. Every adapter's `load_scan_records()` /
//! `load_history()` produces the same canonical `ChatMessage` shape this reads.

use std::collections::{HashMap, HashSet};

use mainframe_types::adapter::{DetectedPr, DetectedPrSource};
use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode};
use serde_json::Value;

use super::DetectedPrCore;
use super::command::{ToolUseMeta, is_pr_create_command, should_scan_tool_result_for_pr};
use super::is_shell_tool;
use super::parse::extract_pr_from_tool_result;

/// Walk messages in order. Only the results of tool calls the live scan
/// trusts are read; a PR in one is `created` when its call ran a PR-create
/// command and `mentioned` otherwise.
pub fn scan_history_for_prs(history: &[ChatMessage]) -> Vec<DetectedPr> {
    let mut scanned = Vec::new();
    let mut seen_prs = HashSet::new();
    let mut calls = TrustedCalls::default();
    for msg in history {
        calls.observe(msg, |pr, creates| {
            if seen_prs.insert((pr.owner.clone(), pr.repo.clone(), pr.number)) {
                let source = if creates {
                    DetectedPrSource::Created
                } else {
                    DetectedPrSource::Mentioned
                };
                scanned.push(pr.with_source(source));
            }
        });
    }
    scanned
}

/// Picks out, in order, the messages `scan_history_for_prs` can learn from,
/// so a streaming reader can drop the rest as it goes: the kept messages
/// scan to the same links as the whole history. Feed it every message.
#[derive(Default)]
pub struct ScanFilter(TrustedCalls);

impl ScanFilter {
    pub fn keep(&mut self, msg: &ChatMessage) -> bool {
        self.0.observe(msg, |_, _| {})
    }
}

/// The open tool calls whose results the scan reads, each with whether it
/// creates a PR. Providers may reuse a call id across tools, so a later call
/// with the same id replaces the earlier one.
#[derive(Default)]
struct TrustedCalls(HashMap<String, bool>);

impl TrustedCalls {
    /// Applies `msg`'s tool calls and results, passing each PR read from a
    /// trusted result to `found`. Returns whether the message changed which
    /// calls are open.
    fn observe(&mut self, msg: &ChatMessage, mut found: impl FnMut(DetectedPrCore, bool)) -> bool {
        let mut changed = false;
        for block in &msg.content {
            match (msg.r#type, block) {
                (
                    ChatMessageType::Assistant,
                    MessageContent::Node(MessageContentNode::ToolUse {
                        id, name, input, ..
                    }),
                ) => {
                    changed |= match trusted_call(name, input.get("command")) {
                        Some(creates) => {
                            self.0.insert(id.clone(), creates);
                            true
                        }
                        None => self.0.remove(id).is_some(),
                    };
                }
                (
                    ChatMessageType::ToolResult,
                    MessageContent::Node(MessageContentNode::ToolResult {
                        tool_use_id,
                        content,
                        ..
                    }),
                ) => {
                    let Some(creates) = self.0.remove(tool_use_id) else {
                        continue;
                    };
                    changed = true;
                    if let Some(pr) = extract_pr_from_tool_result(content) {
                        found(pr, creates);
                    }
                }
                _ => {}
            }
        }
        changed
    }
}

/// `Some(creates)` when the live scan reads this call's result.
fn trusted_call(name: &str, command: Option<&Value>) -> Option<bool> {
    let command = command.and_then(Value::as_str);
    let meta = ToolUseMeta { name, command };
    should_scan_tool_result_for_pr(Some(&meta))
        .then(|| is_shell_tool(name) && command.is_some_and(is_pr_create_command))
}
