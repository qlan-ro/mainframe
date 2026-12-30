//! What [`crate::ComputerUse`] knows: the connection, the one session, and
//! what is left of the sessions chats had before.

use std::collections::HashMap;
use std::sync::Arc;

use mainframe_types::computer::{ComputerPermission, ComputerQuestion, ComputerState, StopReason};

use crate::error::ComputerError;
use crate::link::Link;
use crate::session::{Answer, End, Session};

#[derive(Default)]
pub(crate) struct State {
    pub link: Option<Arc<Link>>,
    pub missing: Vec<ComputerPermission>,
    /// The person hasn't confirmed in the helper's panel that Computer Use is on.
    pub unconfirmed: bool,
    /// The protocol of a helper that speaks another one, until one fits.
    pub incompatible: Option<u32>,
    pub session: Option<Arc<Session>>,
    pub chats: HashMap<String, Past>,
}

/// What the end of a chat's session leaves behind.
#[derive(Default, PartialEq)]
pub(crate) struct Past {
    /// Shown until the chat asks again or the person writes to it.
    ended: Option<ComputerState>,
    /// No call has heard it yet.
    answer: Option<Answer>,
    /// The person pressed Stop and hasn't written since.
    stopped_by_person: bool,
}

impl State {
    pub(crate) fn holds(&self, session: &Arc<Session>) -> bool {
        let current = self.session.as_ref();
        current.is_some_and(|current| Arc::ptr_eq(current, session))
    }

    pub(crate) fn of(&self, chat_id: &str) -> ComputerState {
        if let Some(session) = self.session.as_ref().filter(|s| s.chat_id == chat_id) {
            let active = session.grant().map(|grant| ComputerState::Active {
                app: grant.app,
                mode: grant.mode,
                press_waiting: session.question() == Some(ComputerQuestion::Press),
            });
            return active.unwrap_or(ComputerState::WaitingForApproval);
        }
        if let Some(ended) = self.chats.get(chat_id).and_then(|past| past.ended.clone()) {
            return ended;
        }
        self.helper()
    }

    /// Where the helper stands, whatever the chats do.
    pub(crate) fn helper(&self) -> ComputerState {
        if self.link.is_none() {
            return match self.incompatible {
                Some(_) => ComputerState::HelperIncompatible,
                None => ComputerState::HelperMissing,
            };
        }
        if self.unconfirmed {
            return ComputerState::Unconfirmed;
        }
        if self.missing.is_empty() {
            return ComputerState::Ready;
        }
        ComputerState::PermissionMissing {
            missing: self.missing.clone(),
        }
    }

    /// The answer `chat_id` hasn't heard yet, unless a Stop came after it.
    pub(crate) fn take_answer(&mut self, chat_id: &str) -> Result<Option<Answer>, ComputerError> {
        match self.chats.get_mut(chat_id) {
            Some(past) if past.stopped_by_person => Err(ComputerError::StoppedByPerson),
            Some(past) => Ok(past.answer.take()),
            None => Ok(None),
        }
    }

    /// Gives `session` the free slot.
    pub(crate) fn begin(&mut self, session: &Arc<Session>) -> Result<(), ComputerError> {
        if self.session.is_some() {
            return Err(ComputerError::OtherChat);
        }
        // The connection may have gone since it was read.
        let current = self.link.as_ref();
        if !current.is_some_and(|link| Arc::ptr_eq(link, &session.link)) {
            return Err(ComputerError::HelperMissing);
        }
        let past = self.chats.get(&session.chat_id);
        if past.is_some_and(|past| past.stopped_by_person) {
            return Err(ComputerError::StoppedByPerson);
        }
        self.chats.remove(&session.chat_id);
        self.session = Some(Arc::clone(session));
        Ok(())
    }

    pub(crate) fn note(&mut self, session: &Session, how: End) {
        let app = session.grant().map(|grant| grant.app.name);
        self.change(&session.chat_id, |past| match how {
            End::Released => past.ended = None,
            End::Answered(answer) => {
                if answer == Err(ComputerError::Expired) {
                    let reason = StopReason::NotAnswered;
                    past.ended = Some(ComputerState::Stopped { reason, app });
                }
                past.answer = Some(answer);
            }
            End::Disconnected => past.ended = Some(ComputerState::Disconnected),
            End::Stopped(reason) => {
                past.ended = Some(ComputerState::Stopped { reason, app });
                past.stopped_by_person |= reason == StopReason::Person;
            }
        });
    }

    pub(crate) fn stopped_by_person(&mut self, chat_id: &str) {
        self.change(chat_id, |past| {
            past.stopped_by_person = true;
            past.answer = None;
        });
    }

    /// Whether that changed what the chat shows.
    pub(crate) fn person_spoke(&mut self, chat_id: &str) -> bool {
        let mut shown = false;
        self.change(chat_id, |past| {
            past.stopped_by_person = false;
            // They are back, so the next call asks them again.
            past.answer
                .take_if(|answer| *answer == Err(ComputerError::Expired));
            shown = past.ended.take().is_some();
        });
        shown
    }

    /// Keeps an entry only while it says something.
    fn change(&mut self, chat_id: &str, change: impl FnOnce(&mut Past)) {
        let mut past = self.chats.remove(chat_id).unwrap_or_default();
        change(&mut past);
        if past != Past::default() {
            self.chats.insert(chat_id.to_owned(), past);
        }
    }
}
