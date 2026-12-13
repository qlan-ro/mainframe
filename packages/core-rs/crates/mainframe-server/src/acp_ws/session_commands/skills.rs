//! Each adapter's skills at each working directory, scanned off the request
//! path. A read returns what the last scan found and claims the next scan
//! when that one is missing, older than [`FRESH_FOR`] or made stale by an
//! edit; a scan that overlapped an edit leaves its set stale.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use mainframe_types::skill::Skill;
use mainframe_types::sync::LockExt as _;

const FRESH_FOR: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(super) struct SkillKey {
    pub(super) adapter_id: String,
    pub(super) cwd: String,
}

impl SkillKey {
    pub(super) fn new(adapter_id: &str, cwd: String) -> Self {
        Self {
            adapter_id: adapter_id.to_owned(),
            cwd,
        }
    }
}

/// Proof that the holder runs the key's next scan.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct ScanClaim(u64);

#[derive(Default)]
struct Entry {
    skills: Arc<[Skill]>,
    scanned_at: Option<Instant>,
    scanning: bool,
    edits: u64,
}

impl Entry {
    fn claim(&mut self) -> Option<ScanClaim> {
        let due = !self.scanning && self.scanned_at.is_none_or(|at| at.elapsed() >= FRESH_FOR);
        self.scanning |= due;
        due.then_some(ScanClaim(self.edits))
    }
}

#[derive(Default)]
pub(super) struct SkillCache(Mutex<HashMap<SkillKey, Entry>>);

impl SkillCache {
    /// The skills the last scan found, and a claim when a scan is due.
    pub(super) fn read(&self, key: &SkillKey) -> (Arc<[Skill]>, Option<ScanClaim>) {
        let mut entries = self.0.lock_recover();
        let entry = entries.entry(key.clone()).or_default();
        let claim = entry.claim();
        (Arc::clone(&entry.skills), claim)
    }

    /// The skills the last scan found, claiming no scan: what the chat's
    /// list was built from.
    pub(super) fn peek(&self, key: &SkillKey) -> Arc<[Skill]> {
        let entries = self.0.lock_recover();
        entries
            .get(key)
            .map_or_else(Arc::default, |entry| Arc::clone(&entry.skills))
    }

    /// Record a scan's result, `None` when it failed. Returns whether the set
    /// changed and, when an edit makes another scan due, its claim.
    pub(super) fn finish(
        &self,
        key: &SkillKey,
        claim: ScanClaim,
        found: Option<Vec<Skill>>,
    ) -> (bool, Option<ScanClaim>) {
        let mut entries = self.0.lock_recover();
        let Some(entry) = entries.get_mut(key) else {
            return (false, None);
        };
        entry.scanning = false;
        entry.scanned_at = (entry.edits == claim.0).then(Instant::now);
        let changed = found.is_some_and(|found| {
            let changed = *entry.skills != *found;
            if changed {
                entry.skills = found.into();
            }
            changed
        });
        (changed, entry.claim())
    }

    /// Mark the adapter's sets stale, every adapter's for `None`, and claim
    /// the scans that can start now.
    pub(super) fn invalidate(&self, adapter_id: Option<&str>) -> Vec<(SkillKey, ScanClaim)> {
        let mut entries = self.0.lock_recover();
        entries
            .iter_mut()
            .filter(|(key, _)| adapter_id.is_none_or(|id| key.adapter_id == id))
            .filter_map(|(key, entry)| {
                entry.edits += 1;
                entry.scanned_at = None;
                entry.claim().map(|claim| (key.clone(), claim))
            })
            .collect()
    }
}

#[cfg(test)]
#[path = "skills_tests.rs"]
mod tests;
