//! What each fact about a task changes: a task that starts or runs again, one
//! whose end was reported, one whose end can no longer be observed, and the
//! output of a shell.

use base64::Engine as _;
use mainframe_types::acp::update::{
    SessionState, SessionUpdate, StopReason, TerminalOutput, TerminalOutputChunk, TerminalUpdate,
    UnknownStateUpdate,
};
use mainframe_types::background_task::{BackgroundTask, BackgroundTaskStatus};

use super::super::ChildProjection;
use super::super::frame::ScopedUpdate;
use super::super::launch::idle;
use super::Shape;

impl ChildProjection {
    pub(super) fn task_running(&mut self, task: BackgroundTask, out: &mut Vec<ScopedUpdate>) {
        let index = match self.task_index(&task.id) {
            Some(index) => {
                self.work.tasks[index].task = task;
                index
            }
            None => match self.add_task(task) {
                Some(index) => index,
                None => return,
            },
        };
        if let Shape::Child(child) = self.work.tasks[index].shape {
            self.children[child].launch.ended = None;
            if !matches!(
                self.children[child].reported,
                Some(SessionState::Running(_) | SessionState::RequiresAction(_))
            ) {
                self.transition(child, super::super::state::running(), out);
            }
        }
    }

    /// The end goes out before the snapshot that drops the item.
    pub(super) fn task_ended(&mut self, task: BackgroundTask, out: &mut Vec<ScopedUpdate>) {
        let Some(index) = self.task_index(&task.id) else {
            return;
        };
        let entry = self.work.tasks.remove(index);
        match entry.shape {
            Shape::Child(child) => {
                let reason = reason_of(task.status);
                self.children[child].launch.ended = Some(reason);
                self.transition(child, idle(reason), out);
            }
            Shape::Terminal | Shape::Call if entry.announced => {
                let scope = self.scope_of(&entry);
                let session = self.session_of(scope).to_string();
                let cancellable = self.cancellable(&entry.task);
                out.push(ScopedUpdate::new(
                    &session,
                    super::frames::ended(entry.shape, &task, cancellable),
                ));
            }
            Shape::Terminal | Shape::Call => {}
        }
    }

    /// Nothing says how the task ended, so it gets no final status. Its
    /// control is withdrawn and every list goes unreported until the root
    /// runs again; a child it backed can no longer be observed.
    pub(super) fn task_lost(&mut self, task: BackgroundTask, out: &mut Vec<ScopedUpdate>) {
        let Some(index) = self.task_index(&task.id) else {
            return;
        };
        let entry = self.work.tasks.remove(index);
        self.work.unreported = true;
        match entry.shape {
            Shape::Child(child) => {
                let unknown = SessionState::Unknown(UnknownStateUpdate::default());
                self.transition(child, unknown, out);
            }
            shape if entry.announced && self.cancellable(&entry.task) => {
                let session = self.session_of(self.scope_of(&entry)).to_string();
                out.push(ScopedUpdate::new(
                    &session,
                    super::frames::uncancellable(shape, &task),
                ));
            }
            _ => {}
        }
    }

    /// Bytes the client lacks: appended when they follow what it holds, a
    /// replacement after a gap. An unannounced terminal gets its output with
    /// its announcement.
    pub(super) fn task_output(
        &mut self,
        task_id: &str,
        offset: u64,
        data: &[u8],
        out: &mut Vec<ScopedUpdate>,
    ) {
        let Some(index) = self.task_index(task_id) else {
            return;
        };
        let session = self
            .session_of(self.scope_of(&self.work.tasks[index]))
            .to_string();
        let task = &mut self.work.tasks[index];
        if task.shape != Shape::Terminal {
            return;
        }
        let end = offset + data.len() as u64;
        if !task.announced || end <= task.sent {
            return;
        }
        let update = if offset <= task.sent {
            let fresh = &data[(task.sent - offset) as usize..];
            SessionUpdate::TerminalOutputChunk(TerminalOutputChunk {
                terminal_id: task_id.to_string(),
                data: encode(fresh),
            })
        } else {
            SessionUpdate::TerminalUpdate(TerminalUpdate {
                terminal_id: task_id.to_string(),
                output: Some(Some(TerminalOutput { data: encode(data) })),
                ..TerminalUpdate::default()
            })
        };
        task.sent = end;
        out.push(ScopedUpdate::new(&session, update));
    }
}

pub(super) fn encode(bytes: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

fn reason_of(status: BackgroundTaskStatus) -> StopReason {
    match status {
        BackgroundTaskStatus::Completed | BackgroundTaskStatus::Running => StopReason::EndTurn,
        BackgroundTaskStatus::Failed => StopReason::Error,
        BackgroundTaskStatus::Stopped => StopReason::Cancelled,
    }
}
