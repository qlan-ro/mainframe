//! ACP v2 child sessions in one root session's outbound frames on one
//! connection. A sub-agent launch whose identity is known, a `subagent` tool
//! call that names its prompt and runs in the parent's directories, becomes
//! the child `{root}/agent/{call}`. The child is announced with
//! `subagent_update` on its immediate parent before anything names it. It gets
//! the items whose `parentToolCallId` is its launch, its launch prompt as a
//! `session_message`, and its own state, mirrored on the parent. Everything
//! else stays on the root. The server runs every frame of a root through
//! this at the send layer, so it sees them in wire order, replay and
//! redelivered requests included.

use std::collections::HashMap;

use mainframe_types::acp::update::{SessionState, SessionUpdate};

mod frame;
mod gate;
mod launch;
mod replay;
mod state;
mod work;

pub use frame::ScopedUpdate;
use frame::View;
use launch::Launch;
pub use work::{CancelTarget, SeededTask, WorkFact, WorkSeed};

const CHILD_MARKER: &str = "/agent/";

/// Whether `session_id` names a child session rather than a chat.
pub fn is_child_session(session_id: &str) -> bool {
    session_id.contains(CHILD_MARKER)
}

/// The chat a session belongs to: itself, or a child's root.
pub fn root_of(session_id: &str) -> &str {
    session_id
        .split_once(CHILD_MARKER)
        .map_or(session_id, |(root, _)| root)
}

pub struct ChildProjection {
    root: String,
    children: Vec<Child>,
    /// The launching tool call's item id → its child.
    launches: HashMap<String, usize>,
    /// A child's item id → the child. Every other item is the root's.
    items: HashMap<String, usize>,
    root_running: bool,
    /// While a resume replays history: the children announced so far.
    replay: Option<Vec<usize>>,
    /// Children whose items a replay sent on the root (an extension payload).
    replayed: Vec<usize>,
    /// Report each announced child's current state before the next root state.
    resync: bool,
    work: work::Work,
    /// The JSON-RPC id of each request still open on a child, and the child.
    open: HashMap<String, usize>,
}

struct Seen {
    scope: Option<usize>,
    new_round: bool,
    ends: Vec<(usize, launch::End)>,
}

struct Child {
    id: String,
    parent: Option<usize>,
    launch: Launch,
    announced: bool,
    /// The state last reported for the child on this connection.
    reported: Option<SessionState>,
}

impl ChildProjection {
    pub fn new(root: impl Into<String>) -> Self {
        Self {
            root: root.into(),
            children: Vec::new(),
            launches: HashMap::new(),
            items: HashMap::new(),
            root_running: false,
            replay: None,
            replayed: Vec::new(),
            resync: false,
            work: work::Work::default(),
            open: HashMap::new(),
        }
    }

    /// One outbound update of the root, as the frames to send in its place.
    pub fn project(&mut self, mut update: SessionUpdate) -> Vec<ScopedUpdate> {
        let mut out = Vec::new();
        if let SessionUpdate::StateUpdate(state) = &mut update {
            self.before_root_state(state, &mut out);
            self.on_root_state(state, &mut out);
            *state = self.stamp(None, state.clone());
        }
        self.route(update, &mut out);
        self.refresh(&mut out);
        out
    }

    fn route(&mut self, mut update: SessionUpdate, out: &mut Vec<ScopedUpdate>) {
        let Some(view) = View::of_update(&update) else {
            out.push(ScopedUpdate::new(&self.root, update));
            return;
        };
        let seen = self.observe(&view);
        self.note_delivered(view.id);
        self.add_refs(&mut update);
        match seen.scope {
            Some(child) => self.child_frame(child, seen.new_round, update, out),
            None => out.push(ScopedUpdate::new(&self.root, update)),
        }
        for (child, end) in seen.ends {
            self.apply_end(child, end, out);
        }
    }

    /// Learn what one item frame says: the session it belongs to, a launch
    /// it starts, a new round of a child's work, and the ends it reports.
    fn observe(&mut self, view: &View<'_>) -> Seen {
        let scope = self.learn(view);
        let new_round = scope.is_some_and(|child| self.opens_round(child, view));
        Seen {
            scope,
            new_round,
            ends: self.ends_of(view),
        }
    }

    fn learn(&mut self, view: &View<'_>) -> Option<usize> {
        let scope = self
            .items
            .get(view.id)
            .copied()
            .or_else(|| self.launches.get(view.parent()?).copied());
        if let Some(child) = scope {
            if view.cleared {
                self.items.remove(view.id);
            } else {
                self.items.insert(view.id.to_string(), child);
            }
        }
        if !self.launches.contains_key(view.id)
            && let Some(launch) = Launch::read(view)
        {
            self.add_child(view.id, launch, scope);
        }
        self.note_shell(view, scope);
        scope
    }

    fn add_child(&mut self, launch_id: &str, launch: Launch, parent: Option<usize>) {
        let index = self.children.len();
        self.children.push(Child {
            id: format!("{}{CHILD_MARKER}{}", self.root, launch.source),
            parent,
            launch,
            announced: false,
            reported: None,
        });
        self.launches.insert(launch_id.to_string(), index);
    }

    /// A child item frame: announce the child first, and move a user-role
    /// item to a `session_message` the child received.
    fn child_frame(
        &mut self,
        child: usize,
        new_round: bool,
        update: SessionUpdate,
        out: &mut Vec<ScopedUpdate>,
    ) {
        self.announce(child, out);
        if new_round {
            self.children[child].launch.ended = None;
        }
        self.on_activity(child, out);
        let id = self.children[child].id.clone();
        out.push(ScopedUpdate::new(&id, frame::received(update, &id)));
    }

    /// Announce `child` on its parent, ancestors first, then tell it its
    /// launch prompt. Live, the announcement carries the child's state.
    fn announce(&mut self, child: usize, out: &mut Vec<ScopedUpdate>) {
        if self.children[child].announced {
            return;
        }
        if let Some(parent) = self.children[child].parent {
            self.announce(parent, out);
        }
        self.children[child].announced = true;
        let state = match &mut self.replay {
            Some(announced) => {
                announced.push(child);
                None
            }
            None => Some(self.live_state(child)),
        };
        self.children[child].reported.clone_from(&state);
        let state = state.map(|state| self.stamp(Some(child), state));
        let parent = self.session_of(self.children[child].parent).to_string();
        let entry = &self.children[child];
        out.push(ScopedUpdate::new(
            &parent,
            entry.launch.announcement(&entry.id, state.clone()),
        ));
        if let Some(state) = state {
            out.push(ScopedUpdate::new(
                &entry.id,
                SessionUpdate::StateUpdate(state),
            ));
        }
        if let Some(prompt) = entry.launch.prompt_message(&parent, &entry.id) {
            out.push(ScopedUpdate::new(&entry.id, prompt));
        }
        self.reference_child(child, out);
    }

    fn session_of(&self, child: Option<usize>) -> &str {
        child.map_or(&self.root, |child| &self.children[child].id)
    }
}

#[cfg(test)]
#[path = "children_test_support.rs"]
mod test_support;
#[cfg(test)]
#[path = "children_tests.rs"]
mod tests;
#[cfg(test)]
#[path = "children_tests_replay.rs"]
mod tests_replay;
#[cfg(test)]
#[path = "children_tests_work.rs"]
mod tests_work;
#[cfg(test)]
#[path = "children_tests_work_children.rs"]
mod tests_work_children;
#[cfg(test)]
#[path = "children_tests_work_stop.rs"]
mod tests_work_stop;
#[cfg(test)]
#[path = "children_tests_work_support.rs"]
mod tests_work_support;
