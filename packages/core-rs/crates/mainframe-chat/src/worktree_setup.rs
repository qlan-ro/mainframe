//! Commands that run in a new worktree before its session's first message goes
//! out. Nothing here outlives the daemon: after a restart the message goes out
//! without them.

mod command;
mod output;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use mainframe_types::BoxFuture;
use mainframe_types::events::DaemonEvent;
use mainframe_types::sync::LockExt as _;
use mainframe_types::worktree_setup::{WorktreeSetup, WorktreeSetupStatus, WorktreeSetupUpdate};
use tokio::sync::watch;

use command::Exit;
use output::Output;

type Emit = Arc<dyn Fn(DaemonEvent) + Send + Sync>;
/// Puts one line of Mainframe's own in a session.
type Notice = Arc<dyn Fn(&str, &str) + Send + Sync>;

/// Clients redraw the output no more often than this.
const REPORT_EVERY: Duration = Duration::from_millis(250);

pub(crate) struct NewSetup {
    pub chat_id: String,
    pub folder: PathBuf,
    pub commands: Vec<String>,
    pub attended: bool,
}

struct Run {
    setup: NewSetup,
    state: Mutex<WorktreeSetup>,
    /// Whether messages go out: it is done, or someone chose not to wait.
    open: watch::Sender<bool>,
    task: Mutex<Option<tokio::task::JoinHandle<()>>>,
}

#[derive(Clone)]
pub struct WorktreeSetups {
    runs: Arc<Mutex<HashMap<String, Arc<Run>>>>,
    env: Arc<OnceLock<HashMap<String, String>>>,
    emit: Emit,
    notice: Arc<OnceLock<Notice>>,
}

impl WorktreeSetups {
    pub(crate) fn new(emit: Emit) -> Self {
        Self {
            runs: Arc::default(),
            env: Arc::default(),
            emit,
            notice: Arc::default(),
        }
    }

    /// The environment of the commands. The first call wins.
    pub fn run_with(&self, env: HashMap<String, String>) {
        let _ = self.env.set(env); /* expected */ // Err on a later call.
    }

    pub(crate) fn report_to(&self, notice: Notice) {
        let _ = self.notice.set(notice); /* expected */ // Err on a later call.
    }

    pub(crate) fn begin(&self, setup: NewSetup) {
        if setup.commands.is_empty() {
            return;
        }
        let run = Arc::new(Run {
            state: Mutex::new(fresh()),
            open: watch::Sender::new(false),
            task: Mutex::default(),
            setup,
        });
        let chat_id = run.setup.chat_id.clone();
        self.runs.lock_recover().insert(chat_id, run.clone());
        self.start(&run);
    }

    /// What a session's message waits for now.
    pub fn waiting(&self, chat_id: &str) -> Option<WorktreeSetup> {
        let run = self.run(chat_id)?;
        let state = run.state.lock_recover().clone();
        (!*run.open.borrow()).then_some(state)
    }

    /// Resolves once `chat_id`'s messages may go out; `None` when they may now.
    pub fn held(&self, chat_id: &str) -> Option<BoxFuture<'static, ()>> {
        let run = self.run(chat_id)?;
        let mut open = run.open.subscribe();
        let held = !*open.borrow();
        held.then(|| -> BoxFuture<'static, ()> {
            Box::pin(async move {
                let _ = open.wait_for(|open| *open).await; /* expected */
                // `run` holds the sender.
                drop(run);
            })
        })
    }

    /// [`Self::held`] for a caller that waits either way.
    pub async fn ready(&self, chat_id: &str) {
        if let Some(held) = self.held(chat_id) {
            held.await;
        }
    }

    /// Runs the commands again after a failure.
    pub fn retry(&self, chat_id: &str) {
        let Some(run) = self.run(chat_id) else { return };
        {
            let mut state = run.state.lock_recover();
            if state.status != WorktreeSetupStatus::Failed {
                return;
            }
            *state = fresh();
        }
        self.start(&run);
    }

    /// Lets the messages out. Commands that still run go on.
    pub fn start_now(&self, chat_id: &str) {
        let Some(run) = self.run(chat_id) else { return };
        if run.state.lock_recover().status == WorktreeSetupStatus::Failed {
            self.remove(&run);
        }
        run.open.send_replace(true);
        self.report(chat_id, None);
    }

    /// The session is gone: its commands stop.
    pub(crate) fn drop_chat(&self, chat_id: &str) {
        let Some(run) = self.runs.lock_recover().remove(chat_id) else {
            return;
        };
        if let Some(task) = run.task.lock_recover().take() {
            task.abort();
        }
        run.open.send_replace(true);
    }

    fn run(&self, chat_id: &str) -> Option<Arc<Run>> {
        self.runs.lock_recover().get(chat_id).cloned()
    }

    fn remove(&self, run: &Arc<Run>) {
        let mut runs = self.runs.lock_recover();
        let chat_id = &run.setup.chat_id;
        if runs.get(chat_id).is_some_and(|now| Arc::ptr_eq(now, run)) {
            runs.remove(chat_id);
        }
    }

    fn report(&self, chat_id: &str, setup: Option<WorktreeSetup>) {
        (self.emit)(DaemonEvent::WorktreeSetup(WorktreeSetupUpdate {
            chat_id: chat_id.to_owned(),
            setup,
        }));
    }

    fn start(&self, run: &Arc<Run>) {
        let (setups, driven) = (self.clone(), run.clone());
        let task = tokio::spawn(async move { setups.drive(driven).await });
        *run.task.lock_recover() = Some(task);
    }

    async fn drive(&self, run: Arc<Run>) {
        let chat_id = run.setup.chat_id.as_str();
        let mut output = Output::default();
        let mut failed = None;
        for line in &run.setup.commands {
            output.command(line);
            self.printed(&run, &output);
            let env = self.env.get().cloned().unwrap_or_default();
            let mut last = tokio::time::Instant::now();
            let exit = command::run(line, &run.setup.folder, env, |chunk| {
                output.push(chunk);
                if last.elapsed() >= REPORT_EVERY {
                    last = tokio::time::Instant::now();
                    self.printed(&run, &output);
                }
            })
            .await;
            if exit != Exit::Done {
                tracing::warn!(chat_id, ?exit, "a worktree setup command failed");
                failed = Some((line, exit));
                break;
            }
        }
        match failed {
            None => self.finish(&run),
            Some((line, exit)) => self.fail(&run, line, exit, output),
        }
    }

    fn printed(&self, run: &Run, output: &Output) {
        let state = {
            let mut state = run.state.lock_recover();
            state.output = output.text();
            state.clone()
        };
        if !*run.open.borrow() {
            self.report(&run.setup.chat_id, Some(state));
        }
    }

    fn finish(&self, run: &Arc<Run>) {
        self.remove(run);
        if !run.open.send_replace(true) {
            self.report(&run.setup.chat_id, None);
        }
    }

    fn fail(&self, run: &Arc<Run>, line: &str, exit: Exit, mut output: Output) {
        let code = match exit {
            Exit::Code(code) => Some(code),
            Exit::Done => None,
            Exit::NotStarted(why) => {
                output.push(why.as_bytes());
                None
            }
        };
        let waits = run.setup.attended && !*run.open.borrow();
        if waits {
            {
                let mut state = run.state.lock_recover();
                state.status = WorktreeSetupStatus::Failed;
                state.exit_code = code;
            }
            return self.printed(run, &output);
        }
        let how = code.map_or_else(
            || "It didn’t start.".to_owned(),
            |code| format!("It ended with exit {code}."),
        );
        if let Some(notice) = self.notice.get() {
            notice(
                &run.setup.chat_id,
                &format!("Couldn’t run {line} in the new worktree. {how}"),
            );
        }
        self.finish(run);
    }
}

fn fresh() -> WorktreeSetup {
    WorktreeSetup {
        status: WorktreeSetupStatus::Running,
        started_at: chrono::Utc::now().timestamp_millis(),
        output: String::new(),
        exit_code: None,
    }
}

#[cfg(test)]
mod tests;
