//! What the connection and the helper report, and the state it leads to.

use std::sync::Arc;
use std::sync::atomic::Ordering;

use mainframe_types::computer::{ComputerPermission, ComputerQuestion, StopReason};
use mainframe_types::sync::LockExt as _;

use crate::config::{Change, ComputerConfig, SETTING_CATEGORY, SETTING_KEY, Timing};
use crate::error::ComputerError;
use crate::link::Link;
use crate::loan;
use crate::protocol::{FromHelper, TargetChange};
use crate::service::ComputerUse;
use crate::session::{End, Session};

impl ComputerUse {
    pub(crate) fn config(&self) -> &ComputerConfig {
        &self.config
    }

    pub(crate) fn timing(&self) -> &Timing {
        &self.config.timing
    }

    /// Off unless the store says otherwise, also when it can't be read.
    pub(crate) async fn enabled(&self) -> bool {
        if !self.config.supported {
            return false;
        }
        let setting = self.config.settings.get(SETTING_CATEGORY, SETTING_KEY);
        match setting.await {
            Ok(value) => value.as_deref() == Some("true"),
            Err(error) => {
                tracing::warn!(%error, "could not read the Computer Use setting");
                false
            }
        }
    }

    pub(crate) async fn changed(&self) {
        self.wake.notified().await;
    }

    pub(crate) async fn link(&self) -> Result<Arc<Link>, ComputerError> {
        if !self.enabled().await {
            return Err(ComputerError::Off);
        }
        let state = self.state.lock_recover();
        if state.unconfirmed {
            return Err(ComputerError::Unconfirmed);
        }
        state.link.clone().ok_or(match state.incompatible {
            Some(_) => ComputerError::HelperIncompatible,
            None => ComputerError::HelperMissing,
        })
    }

    pub(crate) fn session_of(&self, chat_id: &str) -> Option<Arc<Session>> {
        let session = self.state.lock_recover().session.clone();
        session.filter(|session| session.chat_id == chat_id)
    }

    pub(crate) fn active_chat(&self) -> Option<String> {
        let state = self.state.lock_recover();
        state.session.as_ref().map(|s| s.chat_id.clone())
    }

    pub(crate) fn connected(&self, link: Arc<Link>, missing: Vec<ComputerPermission>) {
        {
            let mut state = self.state.lock_recover();
            state.link = Some(link);
            state.missing = missing;
            state.incompatible = None;
        }
        (self.config.on_change)(Change::All);
    }

    /// The helper speaks another version. Told and logged once, however often
    /// it is met again.
    pub(crate) fn incompatible(&self, protocol: u32) {
        let known = self.state.lock_recover().incompatible.replace(protocol);
        if known != Some(protocol) {
            tracing::warn!(protocol, "the computer helper speaks another version");
            (self.config.on_change)(Change::All);
        }
    }

    pub(crate) fn disconnected(&self, link: &Link) {
        link.closed.cancel();
        let session = {
            let mut state = self.state.lock_recover();
            state.link = None;
            state.unconfirmed = false;
            state.missing.clear();
            state.session.clone()
        };
        if let Some(session) = session {
            self.end(&session, End::Disconnected);
        }
        (self.config.on_change)(Change::All);
    }

    pub(crate) fn set_missing(&self, missing: Vec<ComputerPermission>) {
        {
            let mut state = self.state.lock_recover();
            if state.missing == missing {
                return;
            }
            state.missing = missing;
        }
        (self.config.on_change)(Change::All);
    }

    pub(crate) fn on_event(&self, event: FromHelper) {
        match event {
            FromHelper::Stopped { chat_id, grant_id } => {
                self.end_grant(&chat_id, &grant_id, StopReason::Person);
            }
            FromHelper::TargetChanged {
                chat_id,
                grant_id,
                change,
            } => {
                let reason = match change {
                    TargetChange::Replaced => StopReason::AppReplaced,
                    TargetChange::Quit | TargetChange::Unknown => StopReason::AppQuit,
                };
                self.end_grant(&chat_id, &grant_id, reason);
            }
            FromHelper::ScreenLocked => {
                let session = self.state.lock_recover().session.clone();
                if let Some(session) = session {
                    self.end(&session, End::Stopped(StopReason::ScreenLocked));
                }
            }
            FromHelper::PersonTookOver { chat_id, grant_id } => {
                if let Some(session) = self.holder(&chat_id, &grant_id) {
                    session.interrupt();
                    self.call_in(&session, loan::TOOK_OVER);
                }
            }
            FromHelper::PermissionsChanged {
                missing_permissions,
            } => self.set_missing(missing_permissions),
            FromHelper::AlwaysAllowedChanged => (self.config.on_change)(Change::All),
            FromHelper::WaitingForPerson { chat_id, waiting } => {
                if let Some(session) = self.session_of(&chat_id)
                    && session.waiting.swap(waiting, Ordering::Relaxed) != waiting
                {
                    (self.config.on_change)(Change::Waiting(chat_id));
                }
            }
            _ => {}
        }
    }

    /// What a panel for `chat_id` asks the person.
    #[must_use]
    pub fn question(&self, chat_id: &str) -> Option<ComputerQuestion> {
        self.session_of(chat_id)?.question()
    }

    /// The session with exactly this grant. An event about an earlier one is
    /// late and means nothing any more.
    fn holder(&self, chat_id: &str, grant_id: &str) -> Option<Arc<Session>> {
        let session = self.session_of(chat_id);
        session.filter(|session| session.has_grant(grant_id))
    }

    fn end_grant(&self, chat_id: &str, grant_id: &str, reason: StopReason) {
        if let Some(session) = self.holder(chat_id, grant_id) {
            self.end(&session, End::Stopped(reason));
        }
    }
}
