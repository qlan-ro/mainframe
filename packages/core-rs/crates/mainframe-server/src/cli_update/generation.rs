//! Per-adapter refresh ordering. A refresh publishes only when nothing that
//! started after it has published, and an update invalidates every refresh
//! still in flight.

use std::collections::HashMap;
use std::sync::Mutex;

use mainframe_types::sync::LockExt as _;

#[derive(Default)]
struct Counters {
    started: u64,
    committed: u64,
}

#[derive(Default)]
pub(super) struct Generations(Mutex<HashMap<String, Counters>>);

impl Generations {
    /// The generation of a refresh starting now.
    pub(super) fn start(&self, adapter_id: &str) -> u64 {
        let mut map = self.0.lock_recover();
        let counters = map.entry(adapter_id.to_owned()).or_default();
        counters.started += 1;
        counters.started
    }

    /// Records `generation` as published; `false` when a newer one already was.
    pub(super) fn try_commit(&self, adapter_id: &str, generation: u64) -> bool {
        let mut map = self.0.lock_recover();
        let counters = map.entry(adapter_id.to_owned()).or_default();
        if generation <= counters.committed {
            return false;
        }
        counters.committed = generation;
        true
    }

    /// Makes every refresh started so far stale.
    pub(super) fn invalidate(&self, adapter_id: &str) {
        let mut map = self.0.lock_recover();
        let counters = map.entry(adapter_id.to_owned()).or_default();
        counters.started += 1;
        counters.committed = counters.started;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_older_refresh_publishes_until_a_newer_one_has() {
        let generations = Generations::default();
        let older = generations.start("codex");
        let newer = generations.start("codex");
        assert!(generations.try_commit("codex", older));
        assert!(generations.try_commit("codex", newer));
        assert!(!generations.try_commit("codex", older));
    }

    #[test]
    fn an_update_invalidates_refreshes_in_flight() {
        let generations = Generations::default();
        let in_flight = generations.start("codex");
        generations.invalidate("codex");
        assert!(!generations.try_commit("codex", in_flight));
        let after = generations.start("codex");
        assert!(generations.try_commit("codex", after));
    }
}
