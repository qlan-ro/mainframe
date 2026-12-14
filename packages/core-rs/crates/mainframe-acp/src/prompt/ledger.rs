//! Pending `session/prompt` submissions per session, coalesced by
//! idempotency key. Every attempt that carries a pending key joins that
//! submission and gets its outcome; a key recorded with an inserted message
//! answers with that message. An error leaves the key unused. `W` is
//! whatever answers one request: the ledger only stores and returns it.

use std::collections::{HashMap, VecDeque};

use mainframe_types::acp::extensions::PromptWithdrawal;

/// Inserted keys remembered per session. A retry of an older one is found
/// by the message id the key derives instead.
const RECENT_KEYS: usize = 256;

pub type SubmissionId = u64;

pub struct PromptLedger<W> {
    sessions: HashMap<String, SessionPrompts<W>>,
    next: SubmissionId,
}

struct SessionPrompts<W> {
    pending: Vec<Pending<W>>,
    inserted: VecDeque<(String, String)>,
}

struct Pending<W> {
    id: SubmissionId,
    key: Option<String>,
    held: Option<String>,
    withdrawal: Option<PromptWithdrawal>,
    waiters: Vec<W>,
}

/// What became of one attempt on arrival.
#[derive(Debug, PartialEq, Eq)]
pub enum Claim<W> {
    /// Its key already inserted this message: answer now.
    Inserted { message_id: String, waiter: W },
    /// It joined the pending submission with its key.
    Joined,
    /// A new submission for the caller to admit, then settle.
    Admit(SubmissionId),
}

/// A settled submission's waiting attempts, and the withdrawal asked for it,
/// if any: the reason a `-32800` reports.
#[derive(Debug, PartialEq, Eq)]
pub struct Settlement<W> {
    pub waiters: Vec<W>,
    pub withdrawal: Option<PromptWithdrawal>,
}

impl<W> Default for PromptLedger<W> {
    fn default() -> Self {
        Self {
            sessions: HashMap::new(),
            next: 0,
        }
    }
}

impl<W> PromptLedger<W> {
    pub fn claim(&mut self, session: &str, key: Option<&str>, waiter: W) -> Claim<W> {
        let prompts = self.session(session);
        if let Some(key) = key {
            if let Some((_, message_id)) = prompts.inserted.iter().find(|(k, _)| k == key) {
                let message_id = message_id.clone();
                return Claim::Inserted { message_id, waiter };
            }
            if let Some(pending) = prompts
                .pending
                .iter_mut()
                .find(|p| p.key.as_deref() == Some(key))
            {
                pending.waiters.push(waiter);
                return Claim::Joined;
            }
        }
        self.next += 1;
        let id = self.next;
        self.session(session).pending.push(Pending {
            id,
            key: key.map(str::to_owned),
            held: None,
            withdrawal: None,
            waiters: vec![waiter],
        });
        Claim::Admit(id)
    }

    /// Admission held the prompt as `message_id`. A withdrawal asked for
    /// while it was being admitted comes back for the caller to carry out.
    pub fn held(
        &mut self,
        session: &str,
        id: SubmissionId,
        message_id: &str,
    ) -> Option<PromptWithdrawal> {
        let pending = self.pending_mut(session, id)?;
        pending.held = Some(message_id.to_owned());
        pending.withdrawal
    }

    /// The withdrawal asked for submission `id` so far, if any.
    pub fn withdrawal(&self, session: &str, id: SubmissionId) -> Option<PromptWithdrawal> {
        let prompts = self.sessions.get(session)?;
        prompts.pending.iter().find(|p| p.id == id)?.withdrawal
    }

    /// End a submission, recording its key when it was inserted.
    pub fn settle(
        &mut self,
        session: &str,
        id: SubmissionId,
        inserted: Option<&str>,
    ) -> Settlement<W> {
        let Some(prompts) = self.sessions.get_mut(session) else {
            return Settlement::default();
        };
        let Some(index) = prompts.pending.iter().position(|p| p.id == id) else {
            return Settlement::default();
        };
        let pending = prompts.pending.remove(index);
        if let (Some(key), Some(message_id)) = (pending.key, inserted) {
            prompts.inserted.push_back((key, message_id.to_owned()));
            if prompts.inserted.len() > RECENT_KEYS {
                prompts.inserted.pop_front();
            }
        }
        Settlement {
            waiters: pending.waiters,
            withdrawal: pending.withdrawal,
        }
    }

    /// Mark withdrawn every pending submission of `session`, whoever sent it
    /// and whether or not anyone still waits on it, for the reason `reason`
    /// gives its waiting attempts. Returns the held messages to take back
    /// now; one still being admitted is taken back when [`Self::held`]
    /// reports it.
    pub fn withdraw_session(
        &mut self,
        session: &str,
        reason: impl Fn(&[W]) -> PromptWithdrawal,
    ) -> Vec<String> {
        let Some(prompts) = self.sessions.get_mut(session) else {
            return Vec::new();
        };
        prompts
            .pending
            .iter_mut()
            .filter_map(|pending| {
                let waiters = &pending.waiters;
                pending.withdrawal.get_or_insert_with(|| reason(waiters));
                pending.held.clone()
            })
            .collect()
    }

    /// Mark withdrawn the submission an attempt matching `attempt` waits on:
    /// its session, and its held message when there is one to take back.
    pub fn withdraw_request(
        &mut self,
        attempt: impl Fn(&W) -> bool,
    ) -> Option<(String, Option<String>)> {
        self.sessions.iter_mut().find_map(|(session, prompts)| {
            let pending = prompts
                .pending
                .iter_mut()
                .find(|pending| pending.waiters.iter().any(&attempt))?;
            pending
                .withdrawal
                .get_or_insert(PromptWithdrawal::RequestCancel);
            Some((session.clone(), pending.held.clone()))
        })
    }

    /// Stop answering attempts matching `attempt` (their connection closed).
    /// Their submissions go on and still record their keys.
    pub fn drop_waiters(&mut self, attempt: impl Fn(&W) -> bool) {
        for prompts in self.sessions.values_mut() {
            for pending in &mut prompts.pending {
                pending.waiters.retain(|waiter| !attempt(waiter));
            }
        }
    }

    pub fn forget_session(&mut self, session: &str) {
        self.sessions.remove(session);
    }

    fn session(&mut self, session: &str) -> &mut SessionPrompts<W> {
        self.sessions
            .entry(session.to_owned())
            .or_insert_with(|| SessionPrompts {
                pending: Vec::new(),
                inserted: VecDeque::new(),
            })
    }

    fn pending_mut(&mut self, session: &str, id: SubmissionId) -> Option<&mut Pending<W>> {
        self.sessions
            .get_mut(session)?
            .pending
            .iter_mut()
            .find(|pending| pending.id == id)
    }
}

impl<W> Default for Settlement<W> {
    fn default() -> Self {
        Self {
            waiters: Vec::new(),
            withdrawal: None,
        }
    }
}

#[cfg(test)]
#[path = "ledger_tests.rs"]
mod tests;
