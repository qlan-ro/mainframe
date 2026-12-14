//! A launching call keeps pointing at what it started: a child session once
//! it is announced, and each terminal a background shell runs. A reference is
//! appended when its target appears, if the connection was sent the call, and
//! to every later replacement of the call's content.

use mainframe_types::acp::tool_call::{ToolCallContent, ToolCallContentChunk};
use mainframe_types::acp::update::SessionUpdate;
use serde_json::Value;

use super::super::ChildProjection;
use super::super::frame::{ScopedUpdate, View};
use super::Scope;

impl ChildProjection {
    /// Remember a call that starts a shell in the background.
    pub(in crate::children) fn note_shell(&mut self, view: &View<'_>, scope: Scope) {
        let background = view
            .tool
            .as_ref()
            .and_then(|tool| tool.raw_input?.get("run_in_background"))
            == Some(&Value::Bool(true));
        if background && !view.is_subagent() {
            self.work.shells.insert(view.id.to_string(), scope);
        }
    }

    /// A launching call this connection was sent, live or in a replay.
    pub(in crate::children) fn note_delivered(&mut self, item: &str) {
        if self.launches.contains_key(item) || self.work.shells.contains_key(item) {
            self.work.delivered.insert(item.to_string());
        }
    }

    /// A launching call's content replaced whole keeps its references.
    pub(in crate::children) fn add_refs(&self, update: &mut SessionUpdate) {
        let SessionUpdate::ToolCallUpdate(call) = update else {
            return;
        };
        let refs = self.refs_of(&call.tool_call_id);
        if let Some(Some(content)) = &mut call.content {
            content.extend(refs);
        }
    }

    fn refs_of(&self, item: &str) -> Vec<ToolCallContent> {
        let mut refs = Vec::new();
        if let Some(&child) = self.launches.get(item)
            && self.children[child].announced
        {
            refs.push(ToolCallContent::Session {
                session_id: self.children[child].id.clone(),
            });
        }
        for terminal in self.work.shell_refs.get(item).into_iter().flatten() {
            refs.push(ToolCallContent::Terminal {
                terminal_id: terminal.clone(),
            });
        }
        refs
    }

    /// Point the call that launched `child` at it, now that it is announced.
    pub(in crate::children) fn reference_child(&self, child: usize, out: &mut Vec<ScopedUpdate>) {
        let Some(item) = self.launches.iter().find_map(|(item, &launched)| {
            (launched == child && self.work.delivered.contains(item)).then_some(item)
        }) else {
            return;
        };
        let reference = ToolCallContent::Session {
            session_id: self.children[child].id.clone(),
        };
        let session = self.session_of(self.children[child].parent);
        out.push(chunk(session, item, reference));
    }

    /// Point a background shell's call at the terminal it runs.
    pub(super) fn reference_terminal(
        &mut self,
        item: &str,
        terminal: &str,
        out: &mut Vec<ScopedUpdate>,
    ) {
        let Some(&scope) = self.work.shells.get(item) else {
            return;
        };
        self.work
            .shell_refs
            .entry(item.to_string())
            .or_default()
            .push(terminal.to_string());
        if self.work.delivered.contains(item) {
            let reference = ToolCallContent::Terminal {
                terminal_id: terminal.to_string(),
            };
            out.push(chunk(self.session_of(scope), item, reference));
        }
    }
}

fn chunk(session: &str, item: &str, content: ToolCallContent) -> ScopedUpdate {
    let update = SessionUpdate::ToolCallContentChunk(ToolCallContentChunk {
        tool_call_id: item.to_string(),
        content,
        meta: None,
    });
    ScopedUpdate::new(session, update)
}
