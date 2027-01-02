//! What became of a request an agent waits for.

use std::collections::{HashMap, HashSet};

use mainframe_types::credential::{CredentialGrant, GrantDuration};
use mainframe_types::sync::LockExt as _;

use super::{Decision, Entry, PendingRequests};
use crate::credentials::Change;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Standing {
    Waiting,
    Approved,
    Declined,
    Withdrawn,
    /// Nobody decided in time.
    Expired,
}

/// The request a call waits for, and where it stands.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Asked {
    pub(crate) request: String,
    pub(crate) standing: Standing,
}

impl PendingRequests {
    /// Where the request for exactly `change` stands. A call hears the end of
    /// the one it `waits_for`. A new call hears an end only in place of one
    /// that left, and otherwise joins what waits. `None`: nobody was asked yet.
    pub(in crate::credentials) fn standing(
        &self,
        change: &Change,
        target: &str,
        waits_for: Option<&str>,
        now_ms: i64,
    ) -> Option<Asked> {
        let mut entries = self.current(now_ms);
        let same = same(&mut entries, change, target);
        let own = same
            .iter()
            .find(|entry| Some(entry.request.id.as_str()) == waits_for);
        if let Some(own) = own {
            return Some(own.asked(now_ms));
        }
        let waiting = same.iter().position(|entry| entry.waits(now_ms));
        let found = waiting.or_else(|| unheard_end(&same))?;
        Some(hear(same, found, now_ms))
    }

    /// Whether a call for exactly `change` left before the person declined it.
    /// It hears that now.
    pub(in crate::credentials) fn declined(
        &self,
        change: &Change,
        target: &str,
        now_ms: i64,
    ) -> bool {
        let mut entries = self.current(now_ms);
        let same = same(&mut entries, change, target);
        let end = unheard_end(&same).filter(|_| !same.iter().any(|entry| entry.waits(now_ms)));
        let declined = end.filter(|at| same[*at].decided == Some(Decision::Declined));
        declined.is_some_and(|at| {
            hear(same, at, now_ms);
            true
        })
    }

    /// A call stopped waiting for the request before it heard an end.
    pub(in crate::credentials) fn leave(&self, id: &str, now_ms: i64) {
        let mut entries = self.current(now_ms);
        let entry = entries.get_mut(id);
        if let Some(entry) = entry.filter(|entry| entry.decided != Some(Decision::Withdrawn)) {
            entry.left += 1;
        }
    }

    pub(in crate::credentials) fn spent(&self, grant_id: &str, now_ms: i64) {
        // A retry after the tool timeout can consume the grant before it polls the decision.
        if let Some(entry) = self.current(now_ms).get_mut(grant_id) {
            entry.spent = true;
        }
    }

    /// How often the chat's agent stopped. A call that started before the
    /// latest stop has nobody left to ask for.
    pub(in crate::credentials) fn stops(&self, chat_id: &str) -> u64 {
        let stops = self.stops.lock_recover();
        stops.get(chat_id).copied().unwrap_or_default()
    }

    /// Ends every undecided request of the chat. A later turn asks afresh.
    /// Whether there was one.
    pub(in crate::credentials) fn withdraw_chat(&self, chat_id: &str, now_ms: i64) -> bool {
        *self.stops.lock_recover().entry(chat_id.into()).or_default() += 1;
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

    /// Ends the undecided requests `ids` and returns the chats that waited.
    pub(in crate::credentials) fn withdraw_ids(
        &self,
        ids: &HashSet<String>,
        now_ms: i64,
    ) -> HashSet<String> {
        self.withdraw(|entry| ids.contains(&entry.request.id), now_ms)
    }

    fn withdraw(&self, ends: impl Fn(&Entry) -> bool, now_ms: i64) -> HashSet<String> {
        let mut entries = self.current(now_ms);
        let mut chats = HashSet::new();
        for entry in entries.values_mut() {
            if entry.decided.is_none() && ends(entry) {
                entry.decided = Some(Decision::Withdrawn);
                entry.left = 0;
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

/// The requests for exactly `change` whose grant no call used.
fn same<'a>(
    entries: &'a mut HashMap<String, Entry>,
    change: &Change,
    target: &str,
) -> Vec<&'a mut Entry> {
    let asked = |entry: &&mut Entry| entry.asks(change, target) && !entry.spent;
    entries.values_mut().filter(asked).collect()
}

/// The newest request that a call left.
fn unheard_end(same: &[&mut Entry]) -> Option<usize> {
    let left = same.iter().enumerate().filter(|(_, entry)| entry.left > 0);
    let newest = left.max_by_key(|(_, entry)| entry.request.created_at);
    newest.map(|(at, _)| at)
}

/// One call hears how the request at `at` stands. Older ones are over.
fn hear(mut same: Vec<&mut Entry>, at: usize, now_ms: i64) -> Asked {
    let heard = same.swap_remove(at);
    heard.left = heard.left.saturating_sub(1);
    for older in same {
        older.left = 0;
    }
    heard.asked(now_ms)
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
    fn asks(&self, change: &Change, target: &str) -> bool {
        let grant = self.request.fields.grant.as_ref();
        self.change == *change && grant.and_then(|grant| grant.target.as_deref()) == Some(target)
    }

    fn asked(&self, now_ms: i64) -> Asked {
        let standing = match self.decided {
            Some(Decision::Approved) => Standing::Approved,
            Some(Decision::Declined) => Standing::Declined,
            Some(Decision::Withdrawn) => Standing::Withdrawn,
            None if self.waits(now_ms) => Standing::Waiting,
            None => Standing::Expired,
        };
        Asked {
            request: self.request.id.clone(),
            standing,
        }
    }
}
