//! Hosts the crate-shared `MessageContent` block builders + the `with_parent`
//! tagger (reused by `event_mapper`); re-exports `convert_thread_items` (from
//! `history_convert.rs`) so external call sites keep compiling.

use std::collections::HashMap;

use mainframe_display::parse_unified_diff::parse_unified_diff;
use mainframe_types::adapter::MessageMetadata;
use mainframe_types::chat::{ChatMessage, ChatMessageType, DiffHunk, MessageContent};
use mainframe_types::content::LeafContent;
use serde_json::{Value, json};

use crate::item_types::{FileChange, PatchChangeKind};

pub use crate::history_convert::convert_thread_items;

/// The live-path counterpart to `make_message`'s id: wraps a Codex thread
/// item's stable id as `on_message`'s vendor id, so the live `ChatMessage`
/// gets the same id `make_message(id, ..)` would give it on history reload.
pub(crate) fn vendor_metadata(id: &str) -> Option<MessageMetadata> {
    Some(MessageMetadata {
        vendor_id: Some(id.to_string()),
        ..Default::default()
    })
}

/// Build a `ChatMessage` with a CALLER-SUPPLIED deterministic id (derived from the
/// Codex thread item's stable `id`), so reconstructing the same items yields the
/// same ids every turn (lets the display delta emitter detect appends/updates).
pub(crate) fn make_message(
    id: &str,
    chat_id: &str,
    r#type: ChatMessageType,
    content: Vec<MessageContent>,
) -> ChatMessage {
    ChatMessage {
        id: id.to_string(),
        chat_id: chat_id.to_string(),
        r#type,
        content,
        timestamp: mainframe_types::time::now_iso8601(),
        metadata: None,
    }
}

pub(crate) fn reasoning_text(summary: &[String], content: &[String]) -> String {
    let s = summary.join("\n");
    if s.is_empty() { content.join("\n") } else { s }
}

pub(crate) fn bash_input(command: &str) -> HashMap<String, Value> {
    let mut m = HashMap::new();
    m.insert("command".to_string(), json!(command));
    m
}

pub(crate) fn file_change_input(
    is_add: bool,
    path: &str,
    diff: &str,
    kind: &PatchChangeKind,
) -> HashMap<String, Value> {
    let mut m = HashMap::new();
    m.insert("file_path".to_string(), json!(path));
    if is_add {
        m.insert("content".to_string(), json!(diff));
    } else {
        m.insert("old_string".to_string(), json!(""));
        m.insert("new_string".to_string(), json!(""));
        if let PatchChangeKind::Update {
            move_path: Some(mp),
        } = kind
        {
            m.insert("move_path".to_string(), json!(mp));
        }
    }
    m
}

/// A change's hunks. Codex puts a unified diff in `diff` only for an update; an
/// added or deleted file has its whole text there, without line prefixes.
pub(crate) fn file_change_patch(change: &FileChange) -> Option<Vec<DiffHunk>> {
    let hunks = match change.kind {
        PatchChangeKind::Update { .. } => parse_unified_diff(&change.diff),
        PatchChangeKind::Add => whole_file_hunk('+', &change.diff),
        PatchChangeKind::Delete => whole_file_hunk('-', &change.diff),
    };
    (!hunks.is_empty()).then_some(hunks)
}

fn whole_file_hunk(mark: char, text: &str) -> Vec<DiffHunk> {
    if text.is_empty() {
        return Vec::new();
    }
    let lines: Vec<String> = text
        .strip_suffix('\n')
        .unwrap_or(text)
        .split('\n')
        .map(|line| format!("{mark}{line}"))
        .collect();
    let count = lines.len() as i64;
    let (old, new) = if mark == '+' {
        ((0, 0), (1, count))
    } else {
        ((1, count), (0, 0))
    };
    vec![DiffHunk {
        old_start: old.0,
        old_lines: old.1,
        new_start: new.0,
        new_lines: new.1,
        lines,
    }]
}

// ── Crate-shared MessageContent block builders (reused by event_mapper) ──────────

pub(crate) fn text_block(text: &str) -> MessageContent {
    MessageContent::Leaf(LeafContent::Text {
        text: text.to_string(),
        parent_tool_use_id: None,
    })
}

pub(crate) fn thinking_block(text: &str) -> MessageContent {
    MessageContent::Leaf(LeafContent::Thinking {
        thinking: text.to_string(),
        parent_tool_use_id: None,
    })
}

pub(crate) fn image_block(media_type: &str, data: &str) -> MessageContent {
    MessageContent::Leaf(LeafContent::Image {
        media_type: media_type.to_string(),
        data: data.into(),
        parent_tool_use_id: None,
    })
}

/// A call as the transcript holds it; an `html_render` call (todo #437)
/// keeps its size but not its document, on the live stream and on replay.
pub(crate) fn tool_use_block(
    id: &str,
    name: &str,
    mut input: HashMap<String, Value>,
) -> MessageContent {
    mainframe_types::html_preview::strip_html_render_input(name, &mut input);
    MessageContent::Node(mainframe_types::chat::MessageContentNode::ToolUse {
        timing: None,
        command_execution: None,
        id: id.to_string(),
        name: name.to_string(),
        input,
        parent_tool_use_id: None,
    })
}

pub(crate) fn tool_result_block(
    tool_use_id: &str,
    content: &str,
    is_error: bool,
    structured_patch: Option<Vec<DiffHunk>>,
) -> MessageContent {
    MessageContent::Node(mainframe_types::chat::MessageContentNode::ToolResult {
        denied: false,
        interrupted: false,
        tool_use_id: tool_use_id.to_string(),
        content: content.to_string(),
        is_error,
        // One shared allocation for every later copy of the hunks.
        structured_patch: structured_patch.map(mainframe_types::shared_slice::SharedSlice::from),
        original_file: None,
        modified_file: None,
        images: Vec::new(),
        parent_tool_use_id: None,
    })
}

pub(crate) fn collab_agent_tool_use(
    id: &str,
    prompt: &str,
    description: &str,
    subagent_type: &str,
    agent_name: Option<&str>,
) -> MessageContent {
    let mut input = HashMap::new();
    input.insert("prompt".to_string(), json!(prompt));
    input.insert("description".to_string(), json!(description));
    input.insert("subagent_type".to_string(), json!(subagent_type));
    if let Some(name) = agent_name {
        input.insert("agentName".to_string(), json!(name));
    }
    tool_use_block(id, "CollabAgent", input)
}

/// Tag a block with `parentToolUseId`.
pub(crate) fn with_parent(block: MessageContent, pid: &str) -> MessageContent {
    set_parent(block, Some(pid.to_string()))
}

#[expect(
    clippy::too_many_lines,
    reason = "exhaustive content variant mapping that preserves parent provenance"
)]
pub(crate) fn set_parent(block: MessageContent, pid: Option<String>) -> MessageContent {
    use mainframe_types::chat::MessageContentNode as N;
    match block {
        MessageContent::Leaf(mut leaf) => {
            *leaf.parent_tool_use_id_mut() = pid;
            MessageContent::Leaf(leaf)
        }
        MessageContent::Node(N::ToolUse {
            id,
            name,
            input,
            timing,
            command_execution,
            ..
        }) => MessageContent::Node(N::ToolUse {
            timing,
            id,
            name,
            input,
            command_execution,
            parent_tool_use_id: pid,
        }),
        MessageContent::Node(N::ToolResult {
            tool_use_id,
            content,
            is_error,
            denied,
            interrupted,
            structured_patch,
            original_file,
            modified_file,
            images,
            ..
        }) => MessageContent::Node(N::ToolResult {
            tool_use_id,
            content,
            is_error,
            denied,
            interrupted,
            structured_patch,
            original_file,
            modified_file,
            images,
            parent_tool_use_id: pid,
        }),
        MessageContent::Node(N::PermissionRequest { request, .. }) => {
            MessageContent::Node(N::PermissionRequest {
                request,
                parent_tool_use_id: pid,
            })
        }
        MessageContent::Node(N::Error { message, .. }) => MessageContent::Node(N::Error {
            message,
            parent_tool_use_id: pid,
        }),
        MessageContent::Node(N::Compaction { compaction, .. }) => {
            MessageContent::Node(N::Compaction {
                compaction,
                parent_tool_use_id: pid,
            })
        }
        // A segment divider is chat-level; it never belongs to a subagent.
        divider @ MessageContent::Node(N::ProviderSwitch { .. }) => divider,
    }
}

/// The id a prompt keeps on reload: the daemon sends its own message id as
/// `clientUserMessageId` and the app-server echoes it as `clientId` (verified
/// on Codex 0.170.0), so the prompt keeps its live id (#467).
pub(crate) fn prompt_id(user: &crate::item_types::UserMessageItem) -> &str {
    user.client_id
        .as_deref()
        .filter(|id| !id.is_empty())
        .unwrap_or(&user.id)
}
