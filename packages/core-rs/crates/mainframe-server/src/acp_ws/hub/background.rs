//! Every chat's running background tasks and the agents its turn waits on, as
//! the tracker reports them, with the newest output of each shell, kept so a
//! resume can seed a connection with what still runs. Facts reach only the
//! connections whose provider reports background work.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use mainframe_acp::children::{SeededTask, WorkFact, WorkSeed};
use mainframe_types::background_task::BackgroundTask;
use mainframe_types::sync::LockExt as _;

use super::super::facade_conn::{FacadeConnection, StreamOp};
use super::FacadeHub;

/// The newest output kept per shell, and the most one read sends.
pub(super) const KEPT_OUTPUT_BYTES: u64 = 64 * 1024;

#[derive(Default)]
pub(super) struct BackgroundRegistry {
    chats: Mutex<HashMap<String, ChatWork>>,
}

#[derive(Default)]
struct ChatWork {
    tasks: Vec<Tracked>,
    /// Tasks were abandoned since the chat's turn last started.
    lost: bool,
}

struct Tracked {
    task: BackgroundTask,
    output: Option<Output>,
}

/// A shell's spool file and the newest bytes read from it.
struct Output {
    path: PathBuf,
    /// Where `kept` starts in the file.
    start: u64,
    kept: Vec<u8>,
}

impl BackgroundRegistry {
    /// Record a running task. One already tracked keeps the output read so far.
    pub(super) fn track(&self, chat_id: &str, task: BackgroundTask, path: Option<PathBuf>) {
        let mut chats = self.chats.lock_recover();
        let chat = chats.entry(chat_id.to_string()).or_default();
        match chat
            .tasks
            .iter_mut()
            .find(|tracked| tracked.task.id == task.id)
        {
            Some(tracked) => tracked.task = task,
            None => chat.tasks.push(Tracked {
                task,
                output: path.map(|path| Output {
                    path,
                    start: 0,
                    kept: Vec::new(),
                }),
            }),
        }
    }

    /// Drop a task that ended. False when it was never tracked.
    pub(super) fn untrack(&self, chat_id: &str, task_id: &str, lost: bool) -> bool {
        let mut chats = self.chats.lock_recover();
        let Some(chat) = chats.get_mut(chat_id) else {
            return false;
        };
        let before = chat.tasks.len();
        chat.tasks.retain(|tracked| tracked.task.id != task_id);
        let removed = chat.tasks.len() < before;
        chat.lost |= removed && lost;
        removed
    }

    pub(super) fn turn_started(&self, chat_id: &str) {
        if let Some(chat) = self.chats.lock_recover().get_mut(chat_id) {
            chat.lost = false;
        }
    }

    pub(super) fn forget(&self, chat_id: &str) {
        self.chats.lock_recover().remove(chat_id);
    }

    /// Every shell whose output is read: its chat, its id, its file and
    /// where the bytes read so far end.
    pub(super) fn shells(&self) -> Vec<(String, String, PathBuf, u64)> {
        let chats = self.chats.lock_recover();
        let mut shells = Vec::new();
        for (chat_id, chat) in chats.iter() {
            for tracked in &chat.tasks {
                if let Some(output) = &tracked.output {
                    let end = output.start + output.kept.len() as u64;
                    let id = tracked.task.id.clone();
                    shells.push((chat_id.clone(), id, output.path.clone(), end));
                }
            }
        }
        shells
    }

    pub(super) fn output_of(&self, chat_id: &str, task_id: &str) -> Option<(PathBuf, u64)> {
        let chats = self.chats.lock_recover();
        let tracked = chats
            .get(chat_id)?
            .tasks
            .iter()
            .find(|t| t.task.id == task_id)?;
        let output = tracked.output.as_ref()?;
        Some((output.path.clone(), output.start + output.kept.len() as u64))
    }

    /// Keep `data`, read at `offset`, within the bound: after a gap it
    /// replaces what was kept.
    pub(super) fn keep(&self, chat_id: &str, task_id: &str, offset: u64, data: &[u8]) {
        let mut chats = self.chats.lock_recover();
        let Some(output) = chats
            .get_mut(chat_id)
            .and_then(|chat| chat.tasks.iter_mut().find(|t| t.task.id == task_id))
            .and_then(|tracked| tracked.output.as_mut())
        else {
            return;
        };
        if offset != output.start + output.kept.len() as u64 {
            output.start = offset;
            output.kept.clear();
        }
        output.kept.extend_from_slice(data);
        let excess = output.kept.len().saturating_sub(KEPT_OUTPUT_BYTES as usize);
        output.kept.drain(..excess);
        output.start += excess as u64;
    }

    fn seed(&self, chat_id: &str) -> WorkSeed {
        let chats = self.chats.lock_recover();
        let Some(chat) = chats.get(chat_id) else {
            return WorkSeed::default();
        };
        let tasks = chat.tasks.iter().map(|tracked| SeededTask {
            task: tracked.task.clone(),
            offset: tracked.output.as_ref().map_or(0, |output| output.start),
            output: tracked
                .output
                .as_ref()
                .map(|output| output.kept.clone())
                .unwrap_or_default(),
        });
        WorkSeed {
            tasks: tasks.collect(),
            lost: chat.lost,
        }
    }
}

impl FacadeHub {
    /// What a resume on `connection` learns of the chat's running work.
    pub(super) fn work_seed(&self, connection: &FacadeConnection, chat_id: &str) -> WorkSeed {
        if !connection.reports_background() {
            return WorkSeed::default();
        }
        self.background.seed(chat_id)
    }

    /// One fact, in each reporting connection's FIFO for the chat.
    pub(super) fn send_work(&self, chat_id: &str, fact: WorkFact) {
        self.apply_stream_op_where(chat_id, StreamOp::Work(Box::new(fact)), |connection| {
            connection.reports_background()
        });
    }
}
