//! Background work in one root's frames: each task the provider runs apart
//! from the foreground turn, shown as the terminal, tool call or child session
//! it is. An item is announced before a `background` snapshot lists it and
//! finalized before one drops it. Work whose end was never observed gets no
//! final status: the lists go unreported until the root runs again. A task
//! the turn waits on shows only as the child it runs, which offers `cancel`
//! but is never listed.

use std::collections::{HashMap, HashSet};

use mainframe_types::acp::update::{BackgroundWork, SessionState};
use mainframe_types::background_task::{BackgroundTask, BackgroundWorkKind};

use super::ChildProjection;
use super::frame::ScopedUpdate;

mod facts;
mod frames;
mod lists;
mod refs;

/// What the daemon learned of one background task of the root's chat.
#[derive(Debug, Clone, PartialEq)]
pub enum WorkFact {
    /// The task runs: it started, was registered again, or changed.
    Running(BackgroundTask),
    /// The task ended, as its provider, a stop or the process probe reported.
    Ended(BackgroundTask),
    /// The provider went away without reporting how the task ended.
    Lost(BackgroundTask),
    /// Bytes at `offset` of a shell task's output.
    Output {
        task_id: String,
        offset: u64,
        data: Vec<u8>,
    },
}

/// A chat's running tasks and the output kept of each, for a resume.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct WorkSeed {
    pub tasks: Vec<SeededTask>,
    /// Tasks were lost since the chat's turn last started.
    pub lost: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SeededTask {
    pub task: BackgroundTask,
    /// Where `output` starts in the task's whole output.
    pub offset: u64,
    pub output: Vec<u8>,
}

/// The item a client asks to stop.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CancelTarget<'a> {
    ToolCall(&'a str),
    Terminal(&'a str),
    /// The child session the request names.
    Session,
}

/// `None` is the root; `Some(child)` one of its children.
pub(super) type Scope = Option<usize>;

#[derive(Default)]
pub(super) struct Work {
    /// The connection's provider reports background work.
    reporting: bool,
    /// Observability was lost: no list until the root runs again.
    unreported: bool,
    tasks: Vec<Task>,
    /// The list each session's last state carried.
    sent: HashMap<Scope, Option<Vec<BackgroundWork>>>,
    /// The root's last state, as reported before any list was added.
    root_state: Option<SessionState>,
    /// Children told they can be cancelled, and the task each one stops.
    cancellable: HashMap<usize, String>,
    /// Launches of background shells: item id → the session it is in.
    shells: HashMap<String, Scope>,
    /// The terminals each shell launch started, for its content.
    shell_refs: HashMap<String, Vec<String>>,
    /// Launching calls this connection was sent since its reset.
    delivered: HashSet<String>,
}

struct Task {
    task: BackgroundTask,
    shape: Shape,
    announced: bool,
    /// The output the client holds ends here.
    sent: u64,
    /// The kept output a resume announces the terminal with.
    held: Option<Vec<u8>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Shape {
    Terminal,
    Call,
    Child(usize),
}

/// The tool call Mainframe starts for work no terminal or child shows.
fn call_id(task_id: &str) -> String {
    format!("task:{task_id}")
}

fn launch_item(task: &BackgroundTask) -> String {
    format!("tool:{}", task.tool_use_id)
}

impl ChildProjection {
    /// Report background work on every state of this root's sessions.
    pub fn report_background(&mut self) {
        self.work.reporting = true;
    }

    pub fn reports_background(&self) -> bool {
        self.work.reporting
    }

    /// Learn the running tasks a resume found, to announce with the current
    /// state.
    pub fn seed_work(&mut self, seed: WorkSeed) {
        if !self.work.reporting {
            return;
        }
        self.work.unreported = seed.lost;
        for SeededTask {
            task,
            offset,
            output,
        } in seed.tasks
        {
            let Some(index) = self.add_task(task) else {
                continue;
            };
            let task = &mut self.work.tasks[index];
            task.sent = offset + output.len() as u64;
            task.held = Some(output);
        }
    }

    /// The frames one fact about a task means for this connection.
    pub fn on_work(&mut self, fact: WorkFact) -> Vec<ScopedUpdate> {
        let mut out = Vec::new();
        if !self.work.reporting {
            return out;
        }
        match fact {
            WorkFact::Running(task) => self.task_running(task, &mut out),
            WorkFact::Ended(task) => self.task_ended(task, &mut out),
            WorkFact::Lost(task) => self.task_lost(task, &mut out),
            WorkFact::Output {
                task_id,
                offset,
                data,
            } => self.task_output(&task_id, offset, &data, &mut out),
        }
        self.refresh(&mut out);
        out
    }

    /// The task to stop for a cancel this connection may send: the item is
    /// announced on `session_id`, still runs and advertises `cancel`.
    pub fn cancel_target(&self, session_id: &str, target: CancelTarget<'_>) -> Option<String> {
        let scope = self.scope_named(session_id)?;
        let task = self.work.tasks.iter().find(|task| {
            task.announced
                && self.cancellable(&task.task)
                && match (target, task.shape) {
                    (CancelTarget::ToolCall(id), Shape::Call) => id == call_id(&task.task.id),
                    (CancelTarget::Terminal(id), Shape::Terminal) => id == task.task.id,
                    (CancelTarget::Session, Shape::Child(child)) => {
                        Some(child) == scope
                            && self.work.cancellable.get(&child) == Some(&task.task.id)
                    }
                    _ => false,
                }
                && (target == CancelTarget::Session || self.scope_of(task) == scope)
        })?;
        Some(task.task.id.clone())
    }

    /// Whether this connection was told of `session_id`: the root, or one of
    /// its children announced here.
    pub fn is_announced(&self, session_id: &str) -> bool {
        self.scope_named(session_id).is_some()
    }

    fn scope_named(&self, session_id: &str) -> Option<Scope> {
        if session_id == self.root {
            return Some(None);
        }
        let child = self
            .children
            .iter()
            .position(|child| child.id == session_id && child.announced)?;
        Some(Some(child))
    }

    /// Work the turn waits on shows only as the child it runs.
    fn add_task(&mut self, task: BackgroundTask) -> Option<usize> {
        let shape = match task.kind {
            BackgroundWorkKind::Bash => Shape::Terminal,
            BackgroundWorkKind::Agent => self
                .children
                .iter()
                .position(|child| child.launch.source == task.tool_use_id)
                .map_or(Shape::Call, Shape::Child),
            BackgroundWorkKind::Workflow | BackgroundWorkKind::Other => Shape::Call,
        };
        if task.foreground && !matches!(shape, Shape::Child(_)) {
            return None;
        }
        self.work.tasks.push(Task {
            task,
            shape,
            announced: false,
            sent: 0,
            held: None,
        });
        Some(self.work.tasks.len() - 1)
    }

    fn task_index(&self, task_id: &str) -> Option<usize> {
        self.work
            .tasks
            .iter()
            .position(|task| task.task.id == task_id)
    }

    /// The session that reports the task: a child's parent, or the session
    /// its launching call is in.
    fn scope_of(&self, task: &Task) -> Scope {
        match task.shape {
            Shape::Child(child) => self.children[child].parent,
            Shape::Terminal | Shape::Call => {
                let item = launch_item(&task.task);
                match self.work.shells.get(&item) {
                    Some(scope) => *scope,
                    None => self.items.get(&item).copied(),
                }
            }
        }
    }

    /// Recovered tasks belong to no live session and cannot be stopped.
    fn cancellable(&self, task: &BackgroundTask) -> bool {
        task.recovered != Some(true)
    }

    /// A task runs `child` apart from the turn.
    pub(super) fn backed(&self, child: usize) -> bool {
        self.work
            .tasks
            .iter()
            .any(|task| task.shape == Shape::Child(child) && !task.task.foreground)
    }

    /// The task `child`'s `cancel` stops: one it runs on that can be stopped.
    fn stoppable(&self, child: usize) -> Option<&BackgroundTask> {
        let task = self
            .work
            .tasks
            .iter()
            .find(|task| task.shape == Shape::Child(child) && self.cancellable(&task.task))?;
        Some(&task.task)
    }
}
