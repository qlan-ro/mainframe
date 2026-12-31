//! User messages awaiting insertion. A message is inserted once it is
//! visible in the transcript; every display emission settles the watches
//! once the update that shows them is out, so a watcher never learns of the
//! insertion first. A message taken out of
//! the queue, one whose agent's process ended before reading it, or one whose
//! chat ends first, settles its watch the same way.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use mainframe_types::chat::{ChatMessage, QueuedMessageRef};
use tokio::sync::watch;

use super::MessageCache;

/// Where a watched user message stands.
#[derive(Debug, Clone, PartialEq)]
pub enum PromptPhase {
    /// Stored, not visible yet: queued, or provisional while the agent takes it.
    Held,
    /// Visible in the transcript, for good.
    Inserted,
    /// Taken out of the queue before it was inserted.
    Removed,
    /// Taken back for its sender, as the queue last held it.
    Withdrawn(Box<QueuedMessageRef>),
    /// Its chat ended before it was inserted.
    Closed,
    /// Written to the agent, whose process ended before replaying it: it may
    /// have been read, or lost with the process.
    Unconfirmed,
}

/// One message's watch, from [`MessageCache::watch_prompt`].
pub struct PromptWatch(watch::Receiver<PromptPhase>);

impl PromptWatch {
    pub fn phase(&self) -> PromptPhase {
        self.0.borrow().clone()
    }

    /// The phase it leaves [`PromptPhase::Held`] for. A manager dropped first
    /// reads as the chat closing.
    pub async fn settled(mut self) -> PromptPhase {
        self.0
            .wait_for(|phase| *phase != PromptPhase::Held)
            .await
            .map_or(PromptPhase::Closed, |phase| phase.clone())
    }
}

/// Watches to settle as [`PromptPhase::Inserted`] once their update is out.
#[derive(Default)]
#[must_use]
pub(crate) struct Inserted(Vec<watch::Sender<PromptPhase>>);

impl Inserted {
    pub(crate) fn settle(self) {
        for sender in self.0 {
            sender.send_replace(PromptPhase::Inserted);
        }
    }
}

#[derive(Default)]
pub(super) struct PromptWatches {
    chats: HashMap<String, HashMap<String, watch::Sender<PromptPhase>>>,
}

impl PromptWatches {
    fn end(&mut self, chat_id: &str, message_id: &str, phase: PromptPhase) {
        let Some(watched) = self.chats.get_mut(chat_id) else {
            return;
        };
        if let Some(sender) = watched.remove(message_id) {
            sender.send_replace(phase);
        }
        if watched.is_empty() {
            self.chats.remove(chat_id);
        }
    }
}

impl MessageCache {
    /// Watch `message_id` of `chat_id`, which a send may not have stored yet.
    pub fn watch_prompt(&mut self, chat_id: &str, message_id: &str) -> PromptWatch {
        if self.prompt_phase(chat_id, message_id) == Some(PromptPhase::Inserted) {
            return PromptWatch(watch::channel(PromptPhase::Inserted).1);
        }
        let sender = self
            .prompts
            .chats
            .entry(chat_id.to_owned())
            .or_default()
            .entry(message_id.to_owned())
            .or_insert_with(|| watch::channel(PromptPhase::Held).0);
        PromptWatch(sender.subscribe())
    }

    /// `Inserted` when visible, `Held` when stored but hidden, `None` when
    /// the chat's transcript has no such message.
    pub fn prompt_phase(&self, chat_id: &str, message_id: &str) -> Option<PromptPhase> {
        let message = self
            .cache
            .get(chat_id)?
            .iter()
            .rfind(|m| m.id == message_id)?;
        Some(if is_hidden(message) {
            PromptPhase::Held
        } else {
            PromptPhase::Inserted
        })
    }

    /// Take the watches of `chat_id` whose message is visible in `shown`, the
    /// history a display update was made from.
    pub(crate) fn take_inserted(&mut self, chat_id: &str, shown: &[ChatMessage]) -> Inserted {
        let Some(watched) = self.prompts.chats.get_mut(chat_id) else {
            return Inserted::default();
        };
        let visible = |id: &String| {
            let message = shown.iter().rfind(|m| m.id == *id);
            message.is_some_and(|m| !is_hidden(m))
        };
        let inserted = watched.extract_if(|id, _| visible(id)).map(|(_, s)| s);
        let inserted = Inserted(inserted.collect());
        if watched.is_empty() {
            self.prompts.chats.remove(chat_id);
        }
        inserted
    }

    /// Show a provisional send where it was stored, once its adapter took it.
    pub(crate) fn reveal_prompt(&mut self, chat_id: &str, message_id: &str) -> bool {
        let Some(messages) = self.cache.get_mut(chat_id).map(Arc::make_mut) else {
            return false;
        };
        let Some(pos) = messages.iter().rposition(|m| m.id == message_id) else {
            return false;
        };
        let metadata = &mut messages[pos].metadata;
        let revealed = metadata
            .as_mut()
            .is_some_and(|map| map.remove("provisional").is_some());
        if metadata.as_ref().is_some_and(HashMap::is_empty) {
            *metadata = None;
        }
        if revealed {
            self.record_change(chat_id, mainframe_display::RawChange::Structural(pos));
        }
        revealed
    }

    /// Remove a queued message that will not be sent, settling its watch.
    pub(crate) fn take_prompt(&mut self, chat_id: &str, message_id: &str) -> bool {
        self.end_prompt(chat_id, message_id, PromptPhase::Removed)
    }

    /// [`Self::take_prompt`] for its sender's withdrawal: the watch carries
    /// `queued`, what the queue last held.
    pub(crate) fn withdraw_prompt(&mut self, chat_id: &str, queued: QueuedMessageRef) -> bool {
        let message_id = queued.message_id.clone();
        let phase = PromptPhase::Withdrawn(Box::new(queued));
        self.end_prompt(chat_id, &message_id, phase)
    }

    fn end_prompt(&mut self, chat_id: &str, message_id: &str, phase: PromptPhase) -> bool {
        let removed = self.remove_by_id(chat_id, message_id);
        self.prompts.end(chat_id, message_id, phase);
        removed
    }

    /// Settle a watch whose message is gone without being inserted.
    pub(crate) fn drop_prompt(&mut self, chat_id: &str, message_id: &str) {
        if self.prompt_phase(chat_id, message_id).is_none() {
            self.prompts.end(chat_id, message_id, PromptPhase::Removed);
        }
    }

    /// Drop the messages of `chat_id` its agent held unread when its process
    /// ended, except `retained` (the daemon's own queue), settling their
    /// watches. Never shown as sent: only the agent's transcript can tell
    /// whether it read one first.
    pub(crate) fn drop_unconfirmed(&mut self, chat_id: &str, retained: &HashSet<String>) -> bool {
        let Some(messages) = self.cache.get_mut(chat_id).map(Arc::make_mut) else {
            return false;
        };
        let unread = |m: &ChatMessage| flagged(m, "queued") && !retained.contains(&m.id);
        let Some(from) = messages.iter().position(unread) else {
            return false;
        };
        let dropped: Vec<_> = messages.extract_if(.., |m| unread(m)).collect();
        self.record_change(chat_id, mainframe_display::RawChange::Structural(from));
        for message in dropped {
            self.prompts
                .end(chat_id, &message.id, PromptPhase::Unconfirmed);
        }
        true
    }

    pub(crate) fn close_prompts(&mut self, chat_id: &str) {
        for (_, sender) in self.prompts.chats.remove(chat_id).into_iter().flatten() {
            sender.send_replace(PromptPhase::Closed);
        }
    }
}

/// Clients see neither a queued message nor a provisional send (the ACP
/// encoder hides the same two).
fn is_hidden(message: &ChatMessage) -> bool {
    ["queued", "provisional"]
        .iter()
        .any(|key| flagged(message, key))
}

fn flagged(message: &ChatMessage, key: &str) -> bool {
    let metadata = message.metadata.as_ref();
    metadata.and_then(|metadata| metadata.get(key)?.as_bool()) == Some(true)
}
