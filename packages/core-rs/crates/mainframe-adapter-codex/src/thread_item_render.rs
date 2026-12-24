//! Renders a completed `ThreadItem` into `SessionSink` calls. Moved out of
//! `event_mapper.rs`'s `handle_item_completed` (was ~117 lines, over the
//! 50-line ceiling) — the notification-dispatch shell stays in event_mapper.rs.

use std::collections::HashMap;
use std::sync::Arc;

use mainframe_adapter_api::SessionSink;
use mainframe_types::chat::{TodoItem, TodoStatus};

use crate::collab_card;
use crate::event_mapper::{CodexSessionState, Owner, resolve_owner};
use crate::history::{
    file_change_input, mcp_result_content, parse_unified_diff, reasoning_text, text_block,
    thinking_block, tool_result_block, tool_use_block, vendor_metadata,
};
use crate::image_generation_render::handle_image_generation;
use crate::item_outcome::item_result_block;
use crate::item_types::{
    CommandExecutionItem, DynamicToolCallItem, FileChangeItem, McpToolCallItem, ReasoningItem,
    ThreadItem, TodoListItem,
};
use crate::session_state::CurrentTurnPlan;
use crate::web_search_render::render_web_search;

/// Dispatches one parsed `ThreadItem` from `item/completed` to the sink. `sink` is
/// already wrapped with `ParentIdSink` by the caller when the item belongs to a
/// spawned sub-agent's thread; `thread_id` is that item's own (unwrapped) Codex
/// thread id, used to key the CollabAgent card engine.
pub(crate) fn render_completed_item(
    item: ThreadItem,
    thread_id: Option<&str>,
    turn_id: Option<&str>,
    sink: &Arc<dyn SessionSink>,
    state: &mut CodexSessionState,
) {
    match item {
        ThreadItem::AgentMessage(m) => render_agent_message(&m.id, &m.text, thread_id, sink, state),
        ThreadItem::Plan(plan) => render_plan(plan, thread_id, sink, state),
        ThreadItem::Reasoning(r) => render_reasoning(&r, sink),
        ThreadItem::CommandExecution(mut c) => {
            let thread = thread_id.or(state.thread_id.as_deref()).unwrap_or_default();
            let out_of_turn = !state.command_state.accepts(thread, turn_id);
            state.command_state.complete(thread, turn_id, &mut c);
            render_command_execution(&c, sink, out_of_turn);
        }
        ThreadItem::FileChange(f) => render_file_change(&f, sink),
        ThreadItem::ImageGeneration(img) => handle_image_generation(
            img,
            sink,
            thread_id.or(state.thread_id.as_deref()),
            state.codex_home.as_deref(),
        ),
        ThreadItem::CollabAgentToolCall(item) => {
            collab_card::on_collab_tool_call(&item, collab_card::Phase::Completed, sink, state);
        }
        ThreadItem::McpToolCall(m) => render_mcp_tool_call(&m, sink),
        ThreadItem::TodoList(item) => render_todo_list(&item, sink),
        // The compaction pill and its gates describe the parent's context; a
        // child's own compaction would read as the parent's.
        ThreadItem::ContextCompaction(item) => {
            if matches!(resolve_owner(thread_id, state), Owner::Parent) {
                crate::compaction::handle_compaction_completed(sink, state, Some(&item.id));
            }
        }
        ThreadItem::DynamicToolCall(d) => render_dynamic_tool_call(&d, sink),
        ThreadItem::EnteredReviewMode(_) => skip_item("enteredReviewMode"),
        ThreadItem::ExitedReviewMode(_) => skip_item("exitedReviewMode"),
        ThreadItem::ImageView(_) => skip_item("imageView"),
        ThreadItem::Sleep(_) => skip_item("sleep"),
        ThreadItem::HookPrompt(_) => skip_item("hookPrompt"),
        // Codex never sends one; `question_log` draws the question live.
        ThreadItem::MainframeQuestion(_) => skip_item("mainframeQuestion"),
        ThreadItem::SubAgentActivity(a) => collab_card::on_sub_agent_activity(&a, sink, state),
        ThreadItem::WebSearch(w) => render_web_search(&w, sink),
        ThreadItem::UserMessage(_) => {
            tracing::debug!("unhandled item type");
        }
    }
}

/// A child's own `agentMessage` also feeds the card engine, so its text becomes
/// the card's closing content if nothing else resolves the card first.
fn render_agent_message(
    id: &str,
    text: &str,
    thread_id: Option<&str>,
    sink: &Arc<dyn SessionSink>,
    state: &mut CodexSessionState,
) {
    // Completion is authoritative — mark the item completed (so a
    // late/duplicate delta for it is dropped) and drop any in-flight overlay
    // text under this id before the completed message lands, so the two
    // never both render.
    state
        .agent_message_partial
        .mark_item_completed(id, thread_id);
    sink.on_message(vec![text_block(text)], vendor_metadata(id));
    if let Some(tid) = thread_id {
        collab_card::record_child_message(tid, text, state);
    }
}

/// Only the parent's plan is kept for the approval card its turn ends with.
fn render_plan(
    plan: CurrentTurnPlan,
    thread_id: Option<&str>,
    sink: &Arc<dyn SessionSink>,
    state: &mut CodexSessionState,
) {
    sink.on_message(vec![text_block(&plan.text)], vendor_metadata(&plan.id));
    if matches!(resolve_owner(thread_id, state), Owner::Parent) {
        state.current_turn_plan = Some(plan);
    }
}

fn skip_item(name: &str) {
    tracing::debug!(item = name, "skipping unrendered thread item");
}

/// `pub(crate)`: shared with `history_convert.rs`'s reload-path rendering so
/// the two paths cannot drift on the naming rule.
pub(crate) fn dynamic_tool_call_name(d: &DynamicToolCallItem) -> String {
    match d.namespace.as_deref().filter(|ns| !ns.is_empty()) {
        Some(ns) => format!("{ns}__{}", d.tool),
        None => d.tool.clone(),
    }
}

pub(crate) fn dynamic_tool_call_input(
    arguments: &serde_json::Value,
) -> HashMap<String, serde_json::Value> {
    match arguments.as_object() {
        Some(map) => map.clone().into_iter().collect(),
        None if arguments.is_null() => HashMap::new(),
        None => HashMap::from([("arguments".to_string(), arguments.clone())]),
    }
}

fn render_dynamic_tool_call(d: &DynamicToolCallItem, sink: &Arc<dyn SessionSink>) {
    let name = dynamic_tool_call_name(d);
    let input = dynamic_tool_call_input(&d.arguments);
    sink.on_message(
        vec![tool_use_block(&d.id, &name, input)],
        vendor_metadata(&d.id),
    );
}

fn render_reasoning(r: &ReasoningItem, sink: &Arc<dyn SessionSink>) {
    sink.on_message(
        vec![thinking_block(&reasoning_text(&r.summary, &r.content))],
        vendor_metadata(&r.id),
    );
}

fn render_command_execution(
    c: &CommandExecutionItem,
    sink: &Arc<dyn SessionSink>,
    out_of_turn: bool,
) {
    let metadata = mainframe_types::adapter::MessageMetadata {
        vendor_id: Some(c.id.clone()),
        out_of_turn,
        ..Default::default()
    };
    sink.on_message(vec![crate::command_metadata::tool_block(c)], Some(metadata));
    if let Some(result) = crate::command_metadata::result_block(c) {
        sink.on_tool_result(vec![result], Some(format!("{}:result", c.id)));
    }
}

fn render_file_change(f: &FileChangeItem, sink: &Arc<dyn SessionSink>) {
    let is_completed = f.status != "inProgress";
    let is_error = f.status == "failed";
    for (index, change) in f.changes.iter().enumerate() {
        let tool_id = format!("{}:{}", f.id, index);
        let is_add = matches!(change.kind, crate::item_types::PatchChangeKind::Add);
        let tool_name = if is_add { "Write" } else { "Edit" };
        let input = file_change_input(is_add, &change.path, &change.diff, &change.kind);
        sink.on_message(
            vec![tool_use_block(&tool_id, tool_name, input)],
            vendor_metadata(&tool_id),
        );
        if is_completed {
            let sp = parse_unified_diff(&change.diff);
            let sp = if sp.is_empty() { None } else { Some(sp) };
            sink.on_tool_result(
                vec![item_result_block(&tool_id, "OK", &f.status, is_error, sp)],
                Some(format!("{tool_id}:result")),
            );
        }
    }
}

fn render_mcp_tool_call(m: &McpToolCallItem, sink: &Arc<dyn SessionSink>) {
    let server = m.server.as_deref().unwrap_or("codex");
    let tool_name = format!("mcp__{server}__{}", m.tool);
    sink.on_message(
        vec![tool_use_block(&m.id, &tool_name, m.arguments.clone())],
        vendor_metadata(&m.id),
    );
    let content = mcp_result_content(m.result.as_ref().map(|r| &r.content), m.error.as_ref());
    sink.on_tool_result(
        vec![tool_result_block(&m.id, &content, m.error.is_some(), None)],
        Some(format!("{}:result", m.id)),
    );
}

fn render_todo_list(item: &TodoListItem, sink: &Arc<dyn SessionSink>) {
    let todos = normalize_todo_list_items(item);
    if !todos.is_empty() {
        sink.on_todo_update(todos);
    }
}

fn normalize_todo_list_items(item: &TodoListItem) -> Vec<TodoItem> {
    item.items
        .iter()
        .map(|t| TodoItem {
            content: t.text.clone(),
            status: if t.completed {
                TodoStatus::Completed
            } else {
                TodoStatus::Pending
            },
            active_form: t.text.clone(),
            priority: None,
        })
        .collect()
}
