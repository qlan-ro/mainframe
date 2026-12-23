//! What the connection and the helper report, and the state it leads to.

use std::sync::Arc;

use mainframe_types::computer::ComputerPermission;
use mainframe_types::sync::LockExt as _;

use crate::config::{ComputerConfig, SETTING_CATEGORY, SETTING_KEY, Timing};
use crate::error::ComputerError;
use crate::link::Link;
use crate::protocol::FromHelper;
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
        let link = self.state.lock_recover().link.clone();
        link.ok_or(ComputerError::HelperMissing)
    }

    pub(crate) fn is_connected(&self) -> bool {
        self.state.lock_recover().link.is_some()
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
        }
        (self.config.on_change)(None);
    }

    pub(crate) fn disconnected(&self, link: &Link) {
        link.closed.cancel();
        let session = {
            let mut state = self.state.lock_recover();
            state.link = None;
            state.missing.clear();
            state.session.clone()
        };
        if let Some(session) = session {
            self.end(&session, End::Disconnected);
        }
        (self.config.on_change)(None);
    }

    pub(crate) fn set_missing(&self, missing: Vec<ComputerPermission>) {
        {
            let mut state = self.state.lock_recover();
            if state.missing == missing {
                return;
            }
            state.missing = missing;
        }
        (self.config.on_change)(None);
    }

    pub(crate) fn on_event(&self, event: FromHelper) {
        let end = |chat_id: &str, how| {
            if let Some(session) = self.session_of(chat_id) {
                self.end(&session, how);
            }
        };
        match event {
            FromHelper::Stopped { chat_id } => end(&chat_id, End::Stopped),
            FromHelper::TargetChanged { chat_id, .. } => end(&chat_id, End::TargetGone),
            FromHelper::ScreenLocked => {
                if let Some(chat_id) = self.active_chat() {
                    end(&chat_id, End::Stopped);
                }
            }
            FromHelper::PersonTookOver { chat_id } => {
                if let Some(session) = self.session_of(&chat_id) {
                    session.interrupt();
                }
            }
            FromHelper::PermissionsChanged {
                missing_permissions,
            } => self.set_missing(missing_permissions),
            _ => {}
        }
    }
}
