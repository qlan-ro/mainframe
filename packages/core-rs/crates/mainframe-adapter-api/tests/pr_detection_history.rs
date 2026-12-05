//! Cold-load PR scan tests for `pr_detection::scan_history_for_prs`. The fixture
//! builders are local copies; `mainframe-server` keeps its own for its tests.

use std::collections::HashMap;

use mainframe_adapter_api::pr_detection::{is_scan_relevant, scan_history_for_prs};
use mainframe_types::adapter::{DetectedPr, DetectedPrSource};
use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode};

fn tool_use_msg(id: &str, tool_use_id: &str, name: &str, command: &str) -> ChatMessage {
    let mut input = HashMap::new();
    input.insert(
        "command".to_string(),
        serde_json::Value::String(command.to_string()),
    );
    ChatMessage {
        id: id.to_string(),
        chat_id: "c1".to_string(),
        r#type: ChatMessageType::Assistant,
        content: vec![MessageContent::Node(MessageContentNode::ToolUse {
            timing: None,
            command_execution: None,
            id: tool_use_id.to_string(),
            name: name.to_string(),
            input,
            parent_tool_use_id: None,
        })],
        timestamp: "2026-01-01T00:00:01.000Z".to_string(),
        metadata: None,
    }
}

fn tool_result_msg(id: &str, tool_use_id: &str, content: &str) -> ChatMessage {
    ChatMessage {
        id: id.to_string(),
        chat_id: "c1".to_string(),
        r#type: ChatMessageType::ToolResult,
        content: vec![MessageContent::Node(MessageContentNode::ToolResult {
            denied: false,
            interrupted: false,
            tool_use_id: tool_use_id.to_string(),
            content: content.to_string(),
            is_error: false,
            structured_patch: None,
            original_file: None,
            modified_file: None,
            images: Vec::new(),
            parent_tool_use_id: None,
        })],
        timestamp: "2026-01-01T00:00:02.000Z".to_string(),
        metadata: None,
    }
}

#[test]
fn scan_history_for_prs_marks_source_created_when_tool_use_id_matches_a_pending_gh_pr_create() {
    let history = vec![
        tool_use_msg("m1", "tu1", "Bash", "gh pr create --title x"),
        tool_result_msg("m2", "tu1", "Created https://github.com/acme/repo/pull/7"),
    ];
    let scanned = scan_history_for_prs(&history);
    assert_eq!(
        scanned,
        vec![DetectedPr {
            url: "https://github.com/acme/repo/pull/7".to_string(),
            owner: "acme".to_string(),
            repo: "repo".to_string(),
            number: 7,
            source: DetectedPrSource::Created,
        }]
    );
}

#[test]
fn scan_history_for_prs_marks_source_mentioned_without_a_matching_pending_create() {
    let history = vec![tool_result_msg(
        "m1",
        "tu-unrelated",
        "See https://github.com/acme/repo/pull/9 for context",
    )];
    let scanned = scan_history_for_prs(&history);
    assert_eq!(
        scanned,
        vec![DetectedPr {
            url: "https://github.com/acme/repo/pull/9".to_string(),
            owner: "acme".to_string(),
            repo: "repo".to_string(),
            number: 9,
            source: DetectedPrSource::Mentioned,
        }]
    );
}

#[test]
fn scan_history_for_prs_dedupes_the_same_pr_seen_in_two_tool_results() {
    let history = vec![
        tool_result_msg("m1", "tu1", "https://github.com/acme/repo/pull/3"),
        tool_result_msg("m2", "tu2", "https://github.com/acme/repo/pull/3 again"),
    ];
    assert_eq!(scan_history_for_prs(&history).len(), 1);
}

#[test]
fn scan_history_for_prs_returns_empty_when_no_pr_url_present() {
    let history = vec![tool_result_msg("m1", "tu1", "no PR here")];
    assert!(scan_history_for_prs(&history).is_empty());
}

#[test]
fn is_scan_relevant_keeps_only_pr_creates_and_results_with_links() {
    let create = tool_use_msg("m1", "tu1", "Bash", "gh pr create --title x");
    let other_command = tool_use_msg("m2", "tu2", "Bash", "ls");
    let other_tool = tool_use_msg("m3", "tu3", "Read", "gh pr create");
    let link = tool_result_msg("m4", "tu1", "https://github.com/acme/repo/pull/7\n");
    let plain = tool_result_msg("m5", "tu2", "file.txt\n");
    assert!(is_scan_relevant(&create));
    assert!(is_scan_relevant(&link));
    assert!(!is_scan_relevant(&other_command));
    assert!(!is_scan_relevant(&other_tool));
    assert!(!is_scan_relevant(&plain));
    let history = [create, other_command, other_tool, link, plain];
    let kept: Vec<_> = history
        .iter()
        .filter(|m| is_scan_relevant(m))
        .cloned()
        .collect();
    assert_eq!(
        format!("{:?}", scan_history_for_prs(&kept)),
        format!("{:?}", scan_history_for_prs(&history))
    );
}
