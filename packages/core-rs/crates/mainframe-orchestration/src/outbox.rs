//! Held agent messages, batched at idle or steered into a running turn for
//! task results. Every change updates the target's agent outbox.

use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

use mainframe_types::sync::LockExt as _;

use crate::errors::cap_chars;

const PREVIEW_CHARS: usize = 120;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OutboxKind {
    /// A `chat_send` in `queue` (or busy `auto`) mode.
    Send,
    /// A delegated task's or started chat's completion owed to its parent.
    TaskResult { task_id: String },
    /// A started chat waits for the person: told to the chat that started it.
    Waiting { task_id: String },
    /// An infrastructure notice (e.g. a queued `Send` dropped at delivery
    /// time), never subject to the ceiling re-check: it reports on a `Send`,
    /// it is not one.
    Notice,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OutboxEntry {
    pub entry_id: String,
    pub target_chat_id: String,
    pub from_chat_id: String,
    pub kind: OutboxKind,
    /// The full message text, marker included.
    pub body: String,
    pub preview: String,
    /// A task result the running turn could not take: it waits for idle.
    pub deferred: bool,
    /// A steer of this entry went out as this provider input and has not
    /// settled. Such an entry is neither steered nor sent again until it does.
    pub steer: Option<SteerAttempt>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SteerAttempt {
    pub input_id: String,
    /// The provider's receipt is still to come. Otherwise the attempt's fate
    /// is unknown, and the provider's transcript settles it once the target
    /// is idle.
    pub awaiting: bool,
}

type Listener = Box<dyn Fn(&str) + Send + Sync>;

#[derive(Default)]
pub struct Outbox {
    entries: Mutex<Vec<OutboxEntry>>,
    next_id: AtomicU64,
    /// Told each target whose held entries changed, after the lock drops (the
    /// listener reads the outbox back).
    listener: Option<Listener>,
}

impl Outbox {
    #[must_use]
    pub(crate) fn observed(listener: impl Fn(&str) + Send + Sync + 'static) -> Self {
        Self {
            listener: Some(Box::new(listener)),
            ..Self::default()
        }
    }

    fn changed<'a>(&self, targets: impl IntoIterator<Item = &'a str>) {
        let Some(listener) = &self.listener else {
            return;
        };
        let mut seen: Vec<&str> = Vec::new();
        for target in targets {
            if !seen.contains(&target) {
                seen.push(target);
                listener(target);
            }
        }
    }

    /// Holds `body` for `target`; returns the entry id. `preview` is the
    /// unwrapped text, cut for display.
    pub(crate) fn push(
        &self,
        target: &str,
        from: &str,
        kind: OutboxKind,
        body: String,
        preview: &str,
    ) -> String {
        self.push_as(target, from, kind, body, preview, None)
    }

    /// [`Self::push`] for an entry whose steer has not settled yet.
    pub(crate) fn push_as(
        &self,
        target: &str,
        from: &str,
        kind: OutboxKind,
        body: String,
        preview: &str,
        steer: Option<SteerAttempt>,
    ) -> String {
        let entry_id = format!("ob{}", self.next_id.fetch_add(1, Ordering::SeqCst) + 1);
        self.lock().push(OutboxEntry {
            entry_id: entry_id.clone(),
            target_chat_id: target.to_string(),
            from_chat_id: from.to_string(),
            kind,
            body,
            preview: cap_chars(preview, PREVIEW_CHARS),
            deferred: false,
            steer,
        });
        self.changed([target]);
        entry_id
    }

    #[must_use]
    pub(crate) fn has_for(&self, target: &str) -> bool {
        self.lock().iter().any(|e| e.target_chat_id == target)
    }

    #[must_use]
    pub(crate) fn targets(&self) -> Vec<String> {
        let mut targets: Vec<String> = self
            .lock()
            .iter()
            .map(|e| e.target_chat_id.clone())
            .collect();
        targets.sort();
        targets.dedup();
        targets
    }

    #[must_use]
    pub(crate) fn list_for(&self, target: &str) -> Vec<OutboxEntry> {
        self.lock()
            .iter()
            .filter(|e| e.target_chat_id == target)
            .cloned()
            .collect()
    }

    /// Removes and returns every entry owed to `target`, oldest first.
    pub(crate) fn take_for(&self, target: &str) -> Vec<OutboxEntry> {
        self.take_matching(target, |_| true)
    }

    /// Every entry for `target` but the steers still unsettled.
    pub(crate) fn take_ready_for(&self, target: &str) -> Vec<OutboxEntry> {
        self.take_matching(target, |entry| entry.steer.is_none())
    }

    pub(crate) fn take_task_results_for(&self, target: &str) -> Vec<OutboxEntry> {
        self.take_matching(target, |entry| {
            entry.steer.is_none() && matches!(entry.kind, OutboxKind::TaskResult { .. })
        })
    }

    /// The task results a running turn may still take as a steer.
    pub(crate) fn take_steerable_results(&self, target: &str) -> Vec<OutboxEntry> {
        self.take_matching(target, |entry| {
            !entry.deferred
                && entry.steer.is_none()
                && matches!(entry.kind, OutboxKind::TaskResult { .. })
        })
    }

    /// The unsettled steers for `target`, one per provider input.
    pub(crate) fn steer_attempts(&self, target: &str) -> Vec<SteerAttempt> {
        let mut attempts: Vec<SteerAttempt> = Vec::new();
        for entry in self.lock().iter().filter(|e| e.target_chat_id == target) {
            if let Some(attempt) = &entry.steer
                && !attempts.iter().any(|a| a.input_id == attempt.input_id)
            {
                attempts.push(attempt.clone());
            }
        }
        attempts
    }

    /// Results still owed under a steer whose receipt was lost.
    pub(crate) fn attempt_entries(&self, target: &str, input_id: &str) -> Vec<OutboxEntry> {
        self.lock()
            .iter()
            .filter(|e| e.target_chat_id == target && carries(e, input_id))
            .cloned()
            .collect()
    }

    /// One steer's receipt is gone: its fate waits for the provider's
    /// transcript. Tells the listener only when that changes anything.
    pub(crate) fn mark_unconfirmed(&self, target: &str, input_id: &str) {
        let mut changed = false;
        for entry in self.lock().iter_mut() {
            if entry.target_chat_id == target
                && let Some(steer) = entry.steer.as_mut().filter(|s| s.input_id == input_id)
                && steer.awaiting
            {
                steer.awaiting = false;
                changed = true;
            }
        }
        if changed {
            self.changed([target]);
        }
    }

    /// Takes the entries one steer carried.
    pub(crate) fn take_attempt(&self, target: &str, input_id: &str) -> Vec<OutboxEntry> {
        self.take_matching(target, |entry| carries(entry, input_id))
    }

    fn take_matching(
        &self,
        target: &str,
        matches: impl Fn(&OutboxEntry) -> bool,
    ) -> Vec<OutboxEntry> {
        let taken: Vec<OutboxEntry> = self
            .lock()
            .extract_if(.., |e| e.target_chat_id == target && matches(e))
            .collect();
        if !taken.is_empty() {
            self.changed([target]);
        }
        taken
    }

    /// Puts entries back at the front, after a failed delivery.
    pub(crate) fn restore(&self, mut taken: Vec<OutboxEntry>) {
        let targets: Vec<String> = taken.iter().map(|e| e.target_chat_id.clone()).collect();
        {
            let mut entries = self.lock();
            taken.append(&mut entries);
            *entries = taken;
        }
        self.changed(targets.iter().map(String::as_str));
    }

    /// Drops one task's delivery wherever it is queued.
    pub(crate) fn drop_task(&self, task_id: &str) {
        self.drop_kind(
            |kind| matches!(kind, OutboxKind::TaskResult { task_id: id } if id == task_id),
        );
    }

    pub(crate) fn drop_waiting(&self, task_id: &str) -> bool {
        self.drop_kind(|kind| matches!(kind, OutboxKind::Waiting { task_id: id } if id == task_id))
    }

    fn drop_kind(&self, matches: impl Fn(&OutboxKind) -> bool) -> bool {
        let dropped: Vec<OutboxEntry> = self.lock().extract_if(.., |e| matches(&e.kind)).collect();
        self.changed(dropped.iter().map(|e| e.target_chat_id.as_str()));
        !dropped.is_empty()
    }

    /// The user's cancel on a pending agent message. `None` when it is gone,
    /// or already went out as a steer the provider may hold.
    pub(crate) fn cancel(&self, target: &str, entry_id: &str) -> Option<OutboxEntry> {
        let removed = {
            let mut entries = self.lock();
            let index = entries.iter().position(|e| {
                e.target_chat_id == target && e.entry_id == entry_id && e.steer.is_none()
            })?;
            entries.remove(index)
        };
        self.changed([target]);
        Some(removed)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Vec<OutboxEntry>> {
        self.entries.lock_recover()
    }
}

fn carries(entry: &OutboxEntry, input_id: &str) -> bool {
    entry
        .steer
        .as_ref()
        .is_some_and(|attempt| attempt.input_id == input_id)
}

/// One user message carrying every held entry, oldest first.
#[must_use]
pub(crate) fn batch_body(entries: &[OutboxEntry]) -> String {
    entries
        .iter()
        .map(|e| e.body.as_str())
        .collect::<Vec<_>>()
        .join("\n\n")
}

#[cfg(test)]
#[path = "outbox_tests.rs"]
mod tests;
