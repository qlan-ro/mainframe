//! `convert_thread_items` (the chat-reload path) and its `user_message_text`
//! helper, kept apart from `history.rs` to keep that file under the 300-line
//! ceiling.

use std::collections::HashMap;

use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode};

use crate::history::{
    file_change_input, make_message, mcp_result_content, reasoning_text, text_block,
    thinking_block, tool_result_block, tool_use_block,
};
use crate::history_collab::ChildSources;
use crate::history_collab_resolve::{
    CardMap, CollabCtx, handle_collab_tool_call, handle_sub_agent_activity, resolve_open_cards,
};
use crate::item_outcome::item_result_block;
use crate::item_types::{AgentMessageItem, PatchChangeKind, ThreadItem};
use crate::session_state::CurrentTurnPlan;
use crate::thread_item_render::{dynamic_tool_call_input, dynamic_tool_call_name};
use crate::thread_registry::AgentMetadata;
use mainframe_display::parse_unified_diff::parse_unified_diff;

#[expect(
    clippy::too_many_lines,
    reason = "exhaustive thread item conversion dispatch table"
)]
pub fn convert_thread_items<'a, 'i>(
    items: impl IntoIterator<Item = &'i ThreadItem> + Clone,
    chat_id: &str,
    children: impl Into<ChildSources<'a>>,
    agent_meta_by_thread: &HashMap<String, AgentMetadata>,
) -> Vec<ChatMessage> {
    let children = children.into();
    let mut messages: Vec<ChatMessage> = Vec::new();
    // Stash spawnAgent prompts (keyed by child thread id) so the matching `wait`
    // item can use them as the TaskGroup card's description.
    let spawn_prompts = crate::history_collab_resolve::spawn_prompts(items.clone());
    let mut cards: CardMap = HashMap::new();
    let ctx = CollabCtx {
        chat_id,
        child_items_by_thread: children.items,
        child_turns: children.turns,
        rollout_briefs: children.rollout_briefs,
        agent_meta_by_thread,
    };

    for item in items {
        match item {
            ThreadItem::AgentMessage(AgentMessageItem { id, text, .. })
            | ThreadItem::Plan(CurrentTurnPlan { id, text }) => {
                messages.push(make_message(
                    id,
                    chat_id,
                    ChatMessageType::Assistant,
                    vec![text_block(text)],
                ));
            }
            ThreadItem::Reasoning(r) => {
                messages.push(make_message(
                    &r.id,
                    chat_id,
                    ChatMessageType::Assistant,
                    vec![thinking_block(&reasoning_text(&r.summary, &r.content))],
                ));
            }
            ThreadItem::CommandExecution(c) => {
                messages.push(make_message(
                    &c.id,
                    chat_id,
                    ChatMessageType::Assistant,
                    vec![crate::command_metadata::tool_block(c)],
                ));
                if let Some(result) = crate::command_metadata::result_block(c) {
                    messages.push(make_message(
                        &format!("{}:result", c.id),
                        chat_id,
                        ChatMessageType::ToolResult,
                        vec![result],
                    ));
                }
            }
            ThreadItem::FileChange(f) => {
                let is_error = f.status == "failed";
                for (index, change) in f.changes.iter().enumerate() {
                    let tool_id = format!("{}:{}", f.id, index);
                    let is_add = matches!(change.kind, PatchChangeKind::Add);
                    let tool_name = if is_add { "Write" } else { "Edit" };
                    let structured_patch = parse_unified_diff(&change.diff);
                    let input = file_change_input(is_add, &change.path, &change.diff, &change.kind);
                    messages.push(make_message(
                        &tool_id,
                        chat_id,
                        ChatMessageType::Assistant,
                        vec![tool_use_block(&tool_id, tool_name, input)],
                    ));
                    let sp = if structured_patch.is_empty() {
                        None
                    } else {
                        Some(structured_patch)
                    };
                    messages.push(make_message(
                        &format!("{tool_id}:result"),
                        chat_id,
                        ChatMessageType::ToolResult,
                        vec![item_result_block(&tool_id, "OK", &f.status, is_error, sp)],
                    ));
                }
            }
            ThreadItem::McpToolCall(m) => {
                let server = m.server.as_deref().unwrap_or("codex");
                let tool_name = format!("mcp__{server}__{}", m.tool);
                messages.push(make_message(
                    &m.id,
                    chat_id,
                    ChatMessageType::Assistant,
                    vec![tool_use_block(&m.id, &tool_name, m.arguments.clone())],
                ));
                let content =
                    mcp_result_content(m.result.as_ref().map(|r| &r.content), m.error.as_ref());
                messages.push(make_message(
                    &format!("{}:result", m.id),
                    chat_id,
                    ChatMessageType::ToolResult,
                    vec![tool_result_block(&m.id, &content, m.error.is_some(), None)],
                ));
            }
            ThreadItem::UserMessage(u) => {
                let text = user_message_text(u);
                let mut content: Vec<_> =
                    u.content.iter().flatten().filter_map(user_image).collect();
                if !text.is_empty() || u.client_id.is_some() {
                    content.push(text_block(&text));
                }
                if content.is_empty() {
                    continue;
                }
                let id = crate::history::prompt_id(u);
                let mut message = make_message(id, chat_id, ChatMessageType::User, content);
                if let Some(uuid) = &u.client_id {
                    message.metadata.get_or_insert_default().insert(
                        "providerInputUuid".into(),
                        serde_json::Value::String(uuid.clone()),
                    );
                }
                messages.push(message);
            }
            ThreadItem::CollabAgentToolCall(item) => {
                handle_collab_tool_call(item, &mut messages, &spawn_prompts, &mut cards, &ctx);
            }
            ThreadItem::SubAgentActivity(a) => {
                handle_sub_agent_activity(a, &mut messages, &spawn_prompts, &mut cards, &ctx);
            }
            ThreadItem::ContextCompaction(c) => {
                // Same "Context compacted" pill Claude's compact_boundary produces.
                messages.push(make_message(
                    &c.id,
                    chat_id,
                    ChatMessageType::System,
                    vec![MessageContent::Node(MessageContentNode::Compaction {
                        compaction: None,
                        parent_tool_use_id: None,
                    })],
                ));
            }
            ThreadItem::ImageGeneration(img) => {
                if let Some(m) =
                    crate::image_generation_history::image_generation_message(img, chat_id)
                {
                    messages.push(m);
                }
            }
            ThreadItem::WebSearch(w) => {
                messages.extend(crate::web_search_history::web_search_messages(w, chat_id));
            }
            // Matches the live path (thread_item_render::render_dynamic_tool_call),
            // which renders exactly this one tool_use block, no result.
            ThreadItem::DynamicToolCall(d) => {
                let name = dynamic_tool_call_name(d);
                let input = dynamic_tool_call_input(&d.arguments);
                messages.push(make_message(
                    &d.id,
                    chat_id,
                    ChatMessageType::Assistant,
                    vec![tool_use_block(&d.id, &name, input)],
                ));
            }
            ThreadItem::MainframeQuestion(q) => messages.extend(q.messages(chat_id)),
            _ => {}
        }
    }

    // Backstop: a card whose child never signals completion via `wait` or a
    // `subAgentActivity` interruption still closes, mirroring the live path's
    // parent-turn-end resolution.
    resolve_open_cards(&mut messages, &mut cards, &ctx);

    messages
}

pub(crate) fn user_message_text(u: &crate::item_types::UserMessageItem) -> String {
    u.content
        .as_ref()
        .and_then(|blocks| {
            blocks
                .iter()
                .find(|b| b.text.as_deref().map(|t| !t.is_empty()).unwrap_or(false))
                .and_then(|b| b.text.clone())
        })
        .or_else(|| u.text.clone())
        .unwrap_or_default()
}

fn user_image(block: &crate::item_types::UserContentBlock) -> Option<MessageContent> {
    let image = match block.kind.as_str() {
        "image" | "input_image" => block
            .url
            .as_deref()
            .and_then(|url| url.strip_prefix("data:"))
            .and_then(|url| url.split_once(";base64,"))
            .filter(|(media_type, _)| media_type.starts_with("image/"))
            .map(|(media_type, data)| crate::history::image_block(media_type, data)),
        "localImage" => block.path.as_deref().and_then(local_user_image),
        _ => return None,
    };
    Some(image.unwrap_or_else(|| text_block("[Image unavailable]")))
}

pub(crate) const LOCAL_IMAGE_LIMIT: u64 = 20 * 1024 * 1024;

fn local_user_image(path: &str) -> Option<MessageContent> {
    let path = std::path::Path::new(path);
    let metadata = path.metadata().ok()?;
    if !metadata.is_file() || metadata.len() > LOCAL_IMAGE_LIMIT {
        return None;
    }
    read_local_image(path, std::fs::File::open(path).ok()?)
}

fn read_local_image(
    path: &std::path::Path,
    mut reader: impl std::io::Read,
) -> Option<MessageContent> {
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    use std::io::Read as _;

    let mut bytes = Vec::with_capacity(12);
    reader.by_ref().take(12).read_to_end(&mut bytes).ok()?;
    let media_type = local_image_media_type(path, &bytes)?;
    reader
        .take(LOCAL_IMAGE_LIMIT + 1 - bytes.len() as u64)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() as u64 > LOCAL_IMAGE_LIMIT {
        return None;
    }
    Some(crate::history::image_block(
        media_type,
        &STANDARD.encode(bytes),
    ))
}

fn local_image_media_type(path: &std::path::Path, bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, ..] => Some("image/png"),
        [0xff, 0xd8, 0xff, ..] => Some("image/jpeg"),
        [b'G', b'I', b'F', b'8', b'7' | b'9', b'a', ..] => Some("image/gif"),
        [
            b'R',
            b'I',
            b'F',
            b'F',
            _,
            _,
            _,
            _,
            b'W',
            b'E',
            b'B',
            b'P',
            ..,
        ] => Some("image/webp"),
        _ => match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
            "png" => Some("image/png"),
            "jpg" | "jpeg" => Some("image/jpeg"),
            "gif" => Some("image/gif"),
            "webp" => Some("image/webp"),
            _ => None,
        },
    }
}

#[test]
fn extensionless_non_image_reads_only_the_header() {
    let mut reader = std::io::Cursor::new([0; 32]);
    assert!(read_local_image(std::path::Path::new("attachment"), &mut reader).is_none());
    assert_eq!(reader.position(), 12);
}
