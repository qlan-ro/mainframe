//! What became of a request an agent waits for.

use super::{Decision, Entry, PendingRequests};
use crate::credentials::Change;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Standing {
    Waiting,
    Approved,
    Declined,
    /// Nobody decided in time.
    Expired,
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
        let news = same.iter().filter(|entry| !entry.told);
        let news = news.max_by_key(|entry| entry.request.created_at);
        let end = news.map(|entry| entry.end());
        for entry in &mut same {
            entry.told = true;
        }
        end
    }
}

impl Entry {
    fn end(&self) -> Standing {
        match self.decided {
            Some(Decision::Approved) => Standing::Approved,
            Some(Decision::Declined) => Standing::Declined,
            None => Standing::Expired,
        }
    }
}
