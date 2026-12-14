//! The `background` snapshot each session's state carries. Items are
//! announced before a snapshot lists them, and a session's state goes out
//! again whenever its list changes.

use mainframe_types::acp::update::{
    BackgroundWork, CancelCapabilities, SessionState, SessionUpdate, SubagentUpdate,
};

use super::super::ChildProjection;
use super::super::frame::ScopedUpdate;
use super::{Scope, Shape, call_id, frames, launch_item};

impl ChildProjection {
    /// Before the root's state goes out: lists resume once it runs again, and
    /// every item it may list is announced first.
    pub(in crate::children) fn before_root_state(
        &mut self,
        state: &SessionState,
        out: &mut Vec<ScopedUpdate>,
    ) {
        if !self.work.reporting {
            return;
        }
        if matches!(state, SessionState::Running(_)) {
            self.work.unreported = false;
        }
        self.work.root_state = Some(state.clone());
        if self.replay.is_none() {
            self.announce_work(out);
            self.sync_capabilities(out);
        }
    }

    /// `state` as it goes out on `scope`'s session: with the session's list,
    /// or none while lists are unreported.
    pub(in crate::children) fn stamp(
        &mut self,
        scope: Scope,
        mut state: SessionState,
    ) -> SessionState {
        if !self.work.reporting {
            return state;
        }
        let list = self.current_list(scope);
        match &mut state {
            SessionState::Running(update) | SessionState::RequiresAction(update) => {
                update.background.clone_from(&list);
            }
            SessionState::Idle(update) => update.background.clone_from(&list),
            SessionState::Unknown(update) => update.background.clone_from(&list),
        }
        self.work.sent.insert(scope, list);
        state
    }

    /// Announce what is new and repeat each state whose list changed, the
    /// children's before their parents'.
    pub(in crate::children) fn refresh(&mut self, out: &mut Vec<ScopedUpdate>) {
        if !self.work.reporting || self.replay.is_some() {
            return;
        }
        self.announce_work(out);
        self.sync_capabilities(out);
        for child in (0..self.children.len()).rev() {
            let entry = &self.children[child];
            if let Some(state) = entry.reported.clone().filter(|_| entry.announced)
                && self.list_changed(Some(child))
            {
                self.emit_child_state(child, state, out);
            }
        }
        if let Some(state) = self.work.root_state.clone()
            && self.list_changed(None)
        {
            let state = self.stamp(None, state);
            out.push(ScopedUpdate::new(
                &self.root,
                SessionUpdate::StateUpdate(state),
            ));
        }
    }

    fn list_changed(&self, scope: Scope) -> bool {
        self.work.sent.get(&scope) != Some(&self.current_list(scope))
    }

    fn current_list(&self, scope: Scope) -> Option<Vec<BackgroundWork>> {
        (!self.work.unreported).then(|| self.list_of(scope))
    }

    fn list_of(&self, scope: Scope) -> Vec<BackgroundWork> {
        let mut list: Vec<BackgroundWork> = self
            .work
            .tasks
            .iter()
            .filter(|task| task.announced && self.scope_of(task) == scope)
            .filter_map(|task| match task.shape {
                Shape::Terminal => Some(BackgroundWork::Terminal {
                    terminal_id: task.task.id.clone(),
                }),
                Shape::Call => Some(BackgroundWork::ToolCall {
                    tool_call_id: call_id(&task.task.id),
                }),
                Shape::Child(_) => None,
            })
            .collect();
        for child in 0..self.children.len() {
            if self.children[child].parent == scope && self.is_listed(child) {
                list.push(BackgroundWork::Subagent {
                    session_id: self.children[child].id.clone(),
                });
            }
        }
        list
    }

    /// A detached child is listed while it is not idle, or while it has
    /// background work of its own.
    fn is_listed(&self, child: usize) -> bool {
        let entry = &self.children[child];
        let detached = entry.launch.is_background() || self.backed(child);
        let quiet = matches!(entry.reported, None | Some(SessionState::Idle(_)));
        entry.announced && detached && (!quiet || !self.list_of(Some(child)).is_empty())
    }

    fn announce_work(&mut self, out: &mut Vec<ScopedUpdate>) {
        for index in 0..self.work.tasks.len() {
            if !self.work.tasks[index].announced {
                self.announce_task(index, out);
            }
        }
    }

    fn announce_task(&mut self, index: usize, out: &mut Vec<ScopedUpdate>) {
        let scope = self.scope_of(&self.work.tasks[index]);
        if let Some(owner) = scope {
            self.announce(owner, out);
        }
        let task = &mut self.work.tasks[index];
        task.announced = true;
        let held = task.held.take();
        let (shape, task) = (task.shape, task.task.clone());
        let cancellable = self.cancellable(&task);
        let session = self.session_of(scope).to_string();
        match shape {
            Shape::Child(child) => self.announce(child, out),
            Shape::Terminal => {
                let update = frames::terminal(&task, held.as_deref(), cancellable);
                out.push(ScopedUpdate::new(&session, update));
                self.reference_terminal(&launch_item(&task), &task.id, out);
            }
            Shape::Call => out.push(ScopedUpdate::new(
                &session,
                frames::call(&task, cancellable),
            )),
        }
    }

    /// A child offers `cancel` while a task it runs on can be stopped.
    fn sync_capabilities(&mut self, out: &mut Vec<ScopedUpdate>) {
        for child in 0..self.children.len() {
            let wanted =
                self.children[child].announced
                    && self.work.tasks.iter().any(|task| {
                        task.shape == Shape::Child(child) && self.cancellable(&task.task)
                    });
            if wanted == self.work.cancellable.contains(&child) {
                continue;
            }
            if wanted {
                self.work.cancellable.insert(child);
            } else {
                self.work.cancellable.remove(&child);
            }
            let update = SessionUpdate::SubagentUpdate(SubagentUpdate {
                session_id: self.children[child].id.clone(),
                capabilities: Some(wanted.then(CancelCapabilities::cancellable)),
                ..SubagentUpdate::default()
            });
            let parent = self.session_of(self.children[child].parent).to_string();
            out.push(ScopedUpdate::new(&parent, update));
        }
    }
}
