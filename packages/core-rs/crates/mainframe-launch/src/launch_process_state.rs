//! Durable per-config status + recent output, kept independent of
//! `LaunchManager`'s live process map (which deletes its entry the instant the
//! child exits). Two races this closes:
//!  - a terminal status (`stopped`/`failed`) would be unobservable if reads went
//!    through the process map: the exit path removes the entry, so a later read
//!    would fall through to a `stopped` default and mask a real failure;
//!  - a fast subprocess (spawn → stdout → exit within one tick) can finish before
//!    a late-attaching console pane observes the live event, so the output buffer
//!    is a durable replay source.
//!
//! Each `start()` of a name begins a new run: its status and output are reset
//! (not deleted) and its generation bumped. Output from an older run of the
//! name, still draining after the restart, is dropped, so a fresh run never
//! carries a previous run's terminal status or output.

use mainframe_types::sync::LockExt as _;
use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex, MutexGuard};

use mainframe_types::events::LaunchStream;
use mainframe_types::launch::LaunchProcessStatus;

/// One buffered stdout/stderr chunk.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LaunchOutputEntry {
    pub stream: LaunchStream,
    pub data: String,
}

/// Cap on buffered output entries kept per config name.
const OUTPUT_BUFFER_CAP: usize = 200;

#[derive(Default)]
struct State {
    statuses: HashMap<String, LaunchProcessStatus>,
    output_buffers: HashMap<String, VecDeque<LaunchOutputEntry>>,
    generations: HashMap<String, u64>,
    pages: HashMap<String, u16>,
}

/// Durable status + output store, cloneable (`Arc`) so the manager's spawned
/// reader/exit tasks share the one instance.
#[derive(Clone, Default)]
pub struct LaunchProcessState {
    inner: Arc<Mutex<State>>,
}

impl LaunchProcessState {
    pub fn new() -> Self {
        Self::default()
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.inner.lock_recover()
    }

    /// Begin a fresh run of `name`: clear the prior run's output and status
    /// and return the new run's generation.
    pub fn begin_run(&self, name: &str) -> u64 {
        let mut state = self.lock();
        state
            .statuses
            .insert(name.to_string(), LaunchProcessStatus::Starting);
        state
            .output_buffers
            .insert(name.to_string(), VecDeque::new());
        state.pages.remove(name);
        let generation = state.generations.entry(name.to_string()).or_default();
        *generation += 1;
        *generation
    }

    /// Whether `generation` is still the latest run of `name`.
    pub fn is_current(&self, name: &str, generation: u64) -> bool {
        self.lock().generations.get(name) == Some(&generation)
    }

    pub fn set_status(&self, name: &str, status: LaunchProcessStatus) {
        let mut state = self.lock();
        if matches!(
            status,
            LaunchProcessStatus::Stopped | LaunchProcessStatus::Failed
        ) {
            state.pages.remove(name);
        }
        state.statuses.insert(name.to_string(), status);
    }

    /// `false` when a newer run of `name` has begun.
    pub(crate) fn set_page(&self, name: &str, generation: u64, port: u16) -> bool {
        let mut state = self.lock();
        let current = state.generations.get(name) == Some(&generation);
        if current {
            state.pages.insert(name.to_string(), port);
        }
        current
    }

    pub fn pages(&self) -> HashMap<String, u16> {
        self.lock().pages.clone()
    }

    pub fn get_status(&self, name: &str) -> LaunchProcessStatus {
        self.lock()
            .statuses
            .get(name)
            .copied()
            .unwrap_or(LaunchProcessStatus::Stopped)
    }

    pub fn get_all_statuses(&self) -> HashMap<String, LaunchProcessStatus> {
        self.lock().statuses.clone()
    }

    /// Buffer and `publish` a chunk of run `generation`'s output, or drop it
    /// when a newer run of `name` has begun. `publish` runs under the state
    /// lock, so a run that begins meanwhile cannot slip in between.
    pub(crate) fn publish_output(
        &self,
        name: &str,
        generation: u64,
        stream: LaunchStream,
        data: String,
        publish: impl FnOnce(String),
    ) {
        let mut state = self.lock();
        if state.generations.get(name) != Some(&generation) {
            return;
        }
        let buffer = state.output_buffers.entry(name.to_string()).or_default();
        buffer.push_back(LaunchOutputEntry {
            stream,
            data: data.clone(),
        });
        if buffer.len() > OUTPUT_BUFFER_CAP {
            buffer.pop_front();
        }
        publish(data);
    }

    /// Buffered stdout/stderr for a config, oldest first.
    pub fn get_output_buffer(&self, name: &str) -> Vec<LaunchOutputEntry> {
        self.lock()
            .output_buffers
            .get(name)
            .map(|b| b.iter().cloned().collect())
            .unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn buffer_output_preserves_order_and_caps_at_200() {
        let state = LaunchProcessState::new();
        let run = state.begin_run("dev");
        for i in 0..250 {
            state.publish_output(
                "dev",
                run,
                LaunchStream::Stdout,
                format!("line-{i}\n"),
                drop,
            );
        }
        let buffer = state.get_output_buffer("dev");
        assert_eq!(buffer.len(), OUTPUT_BUFFER_CAP);
        // Oldest 50 dropped; first retained entry is line-50.
        assert_eq!(buffer.first().unwrap().data, "line-50\n");
        assert_eq!(buffer.last().unwrap().data, "line-249\n");
    }
}
