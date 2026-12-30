//! When the helper runs. No macOS in here, so tests can play the launcher.

use std::time::{Duration, Instant};

use super::Status;

/// After this many quick ends in a row the helper stays closed.
pub(super) const MAX_QUICK_ENDS: u32 = 6;
/// An end after this long is no sign of a broken helper. macOS ends it too,
/// when the person allows it to record the screen.
pub(super) const STEADY: Duration = Duration::from_secs(60);

pub(super) trait Launcher {
    fn is_installed(&self) -> bool;
    /// Returns once the helper runs.
    fn launch(&self) -> Result<Box<dyn Helper>, String>;
}

pub(super) trait Helper {
    fn has_ended(&self) -> bool;
    /// A normal quit, so that it lets go of every key and closes its socket.
    fn quit(&self);
}

struct Running {
    helper: Box<dyn Helper>,
    since: Instant,
    quitting: bool,
}

pub(super) struct Supervisor<L> {
    launcher: L,
    running: Option<Running>,
    quick_ends: u32,
    not_before: Option<Instant>,
}

impl<L: Launcher> Supervisor<L> {
    pub(super) fn new(launcher: L) -> Self {
        Self {
            launcher,
            running: None,
            quick_ends: 0,
            not_before: None,
        }
    }

    pub(super) fn forget_failures(&mut self) {
        self.quick_ends = 0;
        self.not_before = None;
    }

    pub(super) fn tick(&mut self, now: Instant, wanted: bool) -> Status {
        self.notice_end(now);
        if !wanted {
            self.quit();
            self.forget_failures();
            return Status::Off;
        }
        match &self.running {
            // Switched on again before it was gone: the next tick starts another.
            Some(running) if running.quitting => return Status::Starting,
            Some(_) => return Status::Running,
            None => {}
        }
        if !self.launcher.is_installed() {
            return Status::Missing;
        }
        if self.quick_ends >= MAX_QUICK_ENDS {
            return Status::Failed;
        }
        if self.not_before.is_some_and(|time| now < time) {
            return Status::Starting;
        }
        self.launch(now)
    }

    fn launch(&mut self, now: Instant) -> Status {
        match self.launcher.launch() {
            Ok(helper) => {
                self.running = Some(Running {
                    helper,
                    since: now,
                    quitting: false,
                });
                Status::Running
            }
            Err(error) => {
                tracing::warn!("the Computer Use helper did not start: {error}");
                self.count_quick_end(now);
                Status::Starting
            }
        }
    }

    fn notice_end(&mut self, now: Instant) {
        let Some(ended) = self.running.take_if(|running| running.helper.has_ended()) else {
            return;
        };
        if ended.quitting {
            return;
        }
        let ran = now.saturating_duration_since(ended.since);
        if ran >= STEADY {
            self.quick_ends = 0;
        }
        tracing::info!("the Computer Use helper ended after {} s", ran.as_secs());
        self.count_quick_end(now);
    }

    fn count_quick_end(&mut self, now: Instant) {
        self.quick_ends += 1;
        self.not_before = Some(now + Duration::from_secs(1 << self.quick_ends.min(6)));
    }

    fn quit(&mut self) {
        if let Some(running) = self.running.as_mut().filter(|running| !running.quitting) {
            running.quitting = true;
            running.helper.quit();
        }
    }
}
