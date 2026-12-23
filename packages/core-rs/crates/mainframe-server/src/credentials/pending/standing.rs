//! What became of a request an agent waits for.

use super::PendingRequests;
use crate::credentials::Change;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Standing {
    Waiting,
    /// Decided or expired.
    Ended,
}

impl PendingRequests {
    /// Where the requests for exactly `change` stand. An end is told once.
    /// After that, and before the first request, there is nothing to tell.
    pub(in crate::credentials) fn standing(
        &self,
        change: &Change,
        now_ms: i64,
    ) -> Option<Standing> {
        let mut entries = self.current(now_ms);
        let mut same: Vec<_> = entries
            .values_mut()
            .filter(|entry| entry.change == *change)
            .collect();
        if same.iter().any(|entry| entry.waits(now_ms)) {
            return Some(Standing::Waiting);
        }
        let news = same.iter().any(|entry| !entry.told);
        for entry in &mut same {
            entry.told = true;
        }
        news.then_some(Standing::Ended)
    }
}
