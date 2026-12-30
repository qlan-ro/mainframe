//! Gates another client or the provider settled while this client still held them.

use mainframe_types::sync::LockExt as _;
use std::collections::VecDeque;
use std::sync::Mutex;

use super::FacadeConnection;

/// Only an answer already on the wire can still name one of these.
const MEMORY: usize = 32;

/// `(rpc_id, chat_id)`, oldest first.
#[derive(Default)]
pub(super) struct SettledGates(Mutex<VecDeque<(String, String)>>);

impl FacadeConnection {
    /// Withdraws a gate that was settled elsewhere, if this client still holds it.
    pub(crate) fn settle_gate(&self, rpc_id: &str) -> bool {
        let Some(gate) = self.remove_gate(rpc_id) else {
            return false;
        };
        {
            let mut settled = self.settled.0.lock_recover();
            if settled.len() == MEMORY {
                settled.pop_front();
            }
            settled.push_back((rpc_id.to_owned(), gate.chat_id.clone()));
        }
        self.withdraw_gates(vec![(rpc_id.to_owned(), gate)]);
        true
    }

    /// The chat of a gate settled elsewhere, for the first answer that still names it.
    pub(crate) fn take_settled_gate(&self, rpc_id: &str) -> Option<String> {
        let mut settled = self.settled.0.lock_recover();
        let at = settled.iter().position(|(id, _)| id == rpc_id)?;
        settled.remove(at).map(|(_, chat_id)| chat_id)
    }
}
