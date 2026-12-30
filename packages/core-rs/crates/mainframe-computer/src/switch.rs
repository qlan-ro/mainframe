//! The person confirms in the helper's own panel that Computer Use is on. The
//! daemon only names the time it was switched on, so an earlier yes can't
//! serve a later one.

use mainframe_types::settings_kv::SettingsResult;
use mainframe_types::sync::LockExt as _;

use crate::config::{Change, SETTING_CATEGORY, SETTING_KEY};
use crate::protocol::{SwitchState, ToHelper};
use crate::service::ComputerUse;

/// A category of its own, so the general settings don't list it.
const CATEGORY: &str = "computerUse";
const KEY: &str = "switchId";

impl ComputerUse {
    /// The same one until Computer Use is switched off.
    pub(crate) async fn switch_id(&self) -> SettingsResult<String> {
        let settings = &self.config.settings;
        if let Some(id) = settings.get(CATEGORY, KEY).await? {
            return Ok(id);
        }
        let id = nanoid::nanoid!();
        settings.set(CATEGORY, KEY, &id).await?;
        Ok(id)
    }

    /// Tells the helper too, which then asks the person again next time.
    pub(crate) async fn switched_off(&self) {
        let link = self.state.lock_recover().link.clone();
        if let Some(link) = link {
            link.send(ToHelper::SwitchedOff);
            self.disconnected(&link);
        }
        if let Err(error) = self.config.settings.delete(CATEGORY, KEY).await {
            tracing::warn!(%error, "could not forget when Computer Use was switched on");
        }
    }

    pub(crate) async fn on_switch(&self, state: SwitchState) {
        if state == SwitchState::Refused {
            let settings = &self.config.settings;
            if let Err(error) = settings.delete(SETTING_CATEGORY, SETTING_KEY).await {
                tracing::warn!(%error, "could not switch Computer Use off");
            }
            return self.refresh().await;
        }
        self.state.lock_recover().unconfirmed = state != SwitchState::On;
        (self.config.on_change)(Change::All);
    }
}
