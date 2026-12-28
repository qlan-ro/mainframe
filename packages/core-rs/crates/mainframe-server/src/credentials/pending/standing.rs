//! What became of a request an agent waits for.

use std::collections::HashSet;

use mainframe_types::credential::{CredentialGrant, GrantDuration};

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
        target: &str,
        now_ms: i64,
    ) -> Option<Standing> {
        let mut entries = self.current(now_ms);
        let mut same: Vec<_> = entries
            .values_mut()
            .filter(|entry| {
                entry.change == *change
                    && entry
                        .request
                        .fields
                        .grant
                        .as_ref()
                        .and_then(|grant| grant.target.as_deref())
                        == Some(target)
            })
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

    pub(in crate::credentials) fn spent(&self, grant_id: &str, now_ms: i64) {
        // A retry after the tool timeout can consume the grant before it polls the decision.
        if let Some(entry) = self.current(now_ms).get_mut(grant_id) {
            entry.told = true;
        }
    }

    /// Ends every undecided request of the chat without telling its agent, so
    /// a later turn asks afresh. Whether there was one.
    pub(in crate::credentials) fn withdraw_chat(&self, chat_id: &str, now_ms: i64) -> bool {
        let asked_there = |entry: &Entry| entry.change.chat_id() == Some(chat_id);
        !self.withdraw(asked_there, now_ms).is_empty()
    }

    /// Ends every undecided request about the credential and returns the
    /// chats that waited for one.
    pub(in crate::credentials) fn withdraw_credential(
        &self,
        id: &str,
        now_ms: i64,
    ) -> HashSet<String> {
        self.withdraw(|entry| entry.request.credential_id() == id, now_ms)
    }

    fn withdraw(&self, ends: impl Fn(&Entry) -> bool, now_ms: i64) -> HashSet<String> {
        let mut entries = self.current(now_ms);
        let mut chats = HashSet::new();
        for entry in entries.values_mut() {
            if entry.decided.is_none() && ends(entry) {
                entry.decided = Some(Decision::Declined);
                entry.told = true;
                entry.held = None;
                chats.extend(entry.change.chat_id().map(str::to_string));
            }
        }
        chats
    }

    /// Approves the waiting requests `grant` covers and returns their chats.
    pub(in crate::credentials) fn approve_covered(
        &self,
        grant: &CredentialGrant,
        now_ms: i64,
    ) -> HashSet<String> {
        let mut entries = self.current(now_ms);
        let mut chats = HashSet::new();
        for entry in entries.values_mut() {
            if entry.waits(now_ms) && covers(grant, &entry.change) {
                entry.decided = Some(Decision::Approved);
                chats.extend(entry.change.chat_id().map(str::to_string));
            }
        }
        chats
    }
}

fn covers(grant: &CredentialGrant, asked: &Change) -> bool {
    let Change::Grant {
        credential_id,
        grantee,
        access,
        chat_id,
        ..
    } = asked
    else {
        return false;
    };
    let lasts = match grant.duration {
        GrantDuration::Always => true,
        GrantDuration::Chat => grant.chat_id == *chat_id,
        GrantDuration::Once => false,
    };
    lasts
        && grant.credential_id == *credential_id
        && (grant.grantee.kind == mainframe_types::credential::GranteeKind::EverySession
            || grant.grantee == *grantee)
        && grant.access.includes(*access)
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
