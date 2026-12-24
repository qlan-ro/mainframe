//! The apps the person always allows, as the helper keeps them. The daemon can
//! list them and take one back. It has no way to add one.

use mainframe_types::computer::AlwaysAllowedApp;

use crate::config::Change;
use crate::error::ComputerError;
use crate::protocol::{FromHelper, ToHelper};
use crate::service::ComputerUse;

impl ComputerUse {
    pub async fn always_allowed(&self) -> Result<Vec<AlwaysAllowedApp>, ComputerError> {
        self.ask_for_list(|id| ToHelper::ListAlwaysAllowed { id })
            .await
    }

    /// Takes one back and returns what is left. A chat that has the app because
    /// of this entry loses it.
    pub async fn revoke_always_allowed(
        &self,
        entry_id: &str,
    ) -> Result<Vec<AlwaysAllowedApp>, ComputerError> {
        let entry_id = entry_id.to_owned();
        let left = self
            .ask_for_list(|id| ToHelper::RevokeAlwaysAllowed { id, entry_id })
            .await?;
        (self.config().on_change)(Change::All);
        Ok(left)
    }

    async fn ask_for_list(
        &self,
        request: impl FnOnce(u64) -> ToHelper,
    ) -> Result<Vec<AlwaysAllowedApp>, ComputerError> {
        let link = self.link().await?;
        let id = link.next_id();
        let limit = self.timing().status;
        match link.ask(id, limit, request(id)).await {
            Ok(FromHelper::AlwaysAllowed { apps, .. }) => Ok(apps),
            other => {
                tracing::warn!(?other, "the computer helper gave no list of allowed apps");
                Err(ComputerError::NoList)
            }
        }
    }
}
