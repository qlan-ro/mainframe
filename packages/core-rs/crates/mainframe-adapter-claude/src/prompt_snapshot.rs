use std::collections::VecDeque;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::{Arc, Mutex};

use mainframe_types::sync::LockExt as _;

use crate::fork::ResumeTarget;

const MAX_SESSIONS: usize = 1024;

#[derive(Default)]
pub(crate) struct OriginalPrompts {
    entries: Mutex<VecDeque<(String, u64)>>,
}

#[derive(Default)]
pub(crate) struct PromptSnapshot {
    pub(crate) originals: Arc<OriginalPrompts>,
    pending: Mutex<Option<u64>>,
}

impl PromptSnapshot {
    pub(crate) fn prepare(&self, resume: Option<&ResumeTarget>, addition: Option<&str>) -> bool {
        let mut hash = DefaultHasher::new();
        addition.hash(&mut hash);
        let fingerprint = hash.finish();
        // Claude keeps the original snapshot even after a resume with snapshotting off.
        *self.pending.lock_recover() =
            matches!(resume, Some(ResumeTarget::Fresh)).then_some(fingerprint);
        match resume {
            None | Some(ResumeTarget::Fresh) => false,
            Some(ResumeTarget::Fork(_)) => true,
            Some(ResumeTarget::Own(id)) => self
                .originals
                .entries
                .lock_recover()
                .iter()
                .find(|(session_id, _)| session_id == id)
                .is_none_or(|(_, original)| *original != fingerprint),
        }
    }

    pub(crate) fn on_init(&self, id: &str) {
        if id.is_empty() {
            return;
        }
        if let Some(fingerprint) = self.pending.lock_recover().take() {
            let mut entries = self.originals.entries.lock_recover();
            entries.push_front((id.to_owned(), fingerprint));
            entries.truncate(MAX_SESSIONS);
        }
    }
}
