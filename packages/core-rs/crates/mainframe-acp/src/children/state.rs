//! A child's foreground state, reported on the child and mirrored on its
//! parent's `subagent_update`, both copies back to back. It comes only from
//! what Mainframe observed: the launch's own status, a delegated end
//! (`turn.completes`), child activity, a request waiting on the user, and the
//! root's turn ending while the child's end was never seen (`unknown`).

use mainframe_types::acp::update::{
    RunningStateUpdate, SessionState, SessionUpdate, StopReason, SubagentUpdate, UnknownStateUpdate,
};

use super::ChildProjection;
use super::frame::{ScopedUpdate, View};
use super::launch::{End, idle, reason_of};

impl ChildProjection {
    /// Report `state` for an announced child, unless it already stands.
    /// Before the announcement the state waits for it; during a replay it
    /// waits for the current-state report.
    pub(super) fn transition(
        &mut self,
        child: usize,
        state: SessionState,
        out: &mut Vec<ScopedUpdate>,
    ) {
        let entry = &self.children[child];
        if !entry.announced || self.replay.is_some() || entry.reported.as_ref() == Some(&state) {
            return;
        }
        self.children[child].reported = Some(state.clone());
        self.emit_child_state(child, state, out);
    }

    /// The child's state on the child, mirrored on its parent, each with the
    /// child's background list.
    pub(super) fn emit_child_state(
        &mut self,
        child: usize,
        state: SessionState,
        out: &mut Vec<ScopedUpdate>,
    ) {
        let state = self.stamp(Some(child), state);
        let entry = &self.children[child];
        let parent = self.session_of(entry.parent).to_string();
        let id = entry.id.clone();
        let mirror = SessionUpdate::SubagentUpdate(SubagentUpdate {
            session_id: id.clone(),
            state: Some(Some(state.clone())),
            ..SubagentUpdate::default()
        });
        out.push(ScopedUpdate::new(&parent, mirror));
        out.push(ScopedUpdate::new(&id, SessionUpdate::StateUpdate(state)));
    }

    /// What a child with live activity is doing: idle once its end was seen.
    pub(super) fn live_state(&self, child: usize) -> SessionState {
        match self.children[child].launch.ended {
            Some(reason) => idle(reason),
            None => running(),
        }
    }

    /// Activity confirms a child is working unless it already said so, or
    /// its work was seen to end.
    pub(super) fn on_activity(&mut self, child: usize, out: &mut Vec<ScopedUpdate>) {
        if matches!(
            self.children[child].reported,
            Some(SessionState::Running(_) | SessionState::RequiresAction(_))
        ) {
            return;
        }
        let state = self.live_state(child);
        self.transition(child, state, out);
    }

    /// The child is waiting on the user for one of its requests.
    pub(super) fn on_request(&mut self, child: usize, out: &mut Vec<ScopedUpdate>) {
        let waiting = SessionState::RequiresAction(RunningStateUpdate::default());
        self.transition(child, waiting, out);
    }

    /// The ends an item frame reports: its launch's status, and the launches
    /// whose delegated work it says ended.
    pub(super) fn ends_of(&mut self, view: &View<'_>) -> Vec<(usize, End)> {
        let mut ends = Vec::new();
        if let (Some(&child), Some(tool)) = (self.launches.get(view.id), &view.tool)
            && let Some(status) = tool.status
            && let Some(end) = self.children[child].launch.end_of(status, tool.content)
        {
            ends.push((child, end));
        }
        for (call, status) in view.completes() {
            if let Some(&child) = self.launches.get(&format!("tool:{call}")) {
                ends.push((child, End::Ended(reason_of(status))));
            }
        }
        ends
    }

    /// A cancelled end stands until the child works again: a stopped
    /// launch then fails, reporting the same stop.
    pub(super) fn apply_end(&mut self, child: usize, end: End, out: &mut Vec<ScopedUpdate>) {
        match end {
            End::Reopened => self.children[child].launch.ended = None,
            End::Ended(_) if self.children[child].launch.ended == Some(StopReason::Cancelled) => {}
            End::Ended(reason) => {
                self.children[child].launch.ended = Some(reason);
                self.transition(child, idle(reason), out);
            }
        }
    }

    /// A child item that opens a later round than any seen before starts new
    /// work for a child whose earlier work ended.
    pub(super) fn opens_round(&mut self, child: usize, view: &View<'_>) -> bool {
        let Some(round) = view.round() else {
            return false;
        };
        let launch = &mut self.children[child].launch;
        let newer = launch.round.is_none_or(|seen| round > seen);
        if newer {
            launch.round = Some(round);
        }
        newer && view.created() && launch.ended.is_some()
    }

    /// The root's state is about to go out. After a replay, each announced
    /// child's current state goes first. When the root's turn ends, a child
    /// still reported working whose end was never seen becomes `unknown`,
    /// unless it runs in the background.
    pub(super) fn on_root_state(&mut self, state: &SessionState, out: &mut Vec<ScopedUpdate>) {
        self.root_running = matches!(
            state,
            SessionState::Running(_) | SessionState::RequiresAction(_)
        );
        if std::mem::take(&mut self.resync) {
            self.report_current(out);
        }
        for child in 0..self.children.len() {
            let entry = &self.children[child];
            let next = match (state, &entry.reported) {
                (
                    SessionState::Idle(_),
                    Some(SessionState::Running(_) | SessionState::RequiresAction(_)),
                ) if !entry.launch.is_background() => {
                    SessionState::Unknown(UnknownStateUpdate::default())
                }
                _ => continue,
            };
            self.transition(child, next, out);
        }
    }

    /// Each announced child's state after a resume, when it can be told: idle
    /// once its end was seen, working while the root's turn still waits on
    /// it. Anything else stays unconfirmed rather than guessed.
    fn report_current(&mut self, out: &mut Vec<ScopedUpdate>) {
        for child in 0..self.children.len() {
            let entry = &self.children[child];
            if !entry.announced {
                continue;
            }
            let state = match entry.launch.ended {
                Some(reason) => idle(reason),
                None if self.root_running && !entry.launch.is_background() => running(),
                None if self.backed(child) => running(),
                None => continue,
            };
            self.transition(child, state, out);
        }
    }
}

pub(super) fn running() -> SessionState {
    SessionState::Running(RunningStateUpdate::default())
}
