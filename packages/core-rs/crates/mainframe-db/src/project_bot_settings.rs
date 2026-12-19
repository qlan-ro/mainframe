//! A member's edits to one private specialist: its instructions and its
//! delegation mode, saved only over the values the member last read.

use mainframe_types::project_bots::{BotSettings, ProjectBot};
use rusqlite::params;

use crate::DbError;
use crate::project_bots::ProjectBotsRepository;

/// The result of saving a specialist's settings over the ones last read.
pub enum BotSettingsSave {
    Saved(ProjectBot),
    Stale(ProjectBot),
    /// No specialist with that id in the project; coordinators included.
    Missing,
}

impl ProjectBotsRepository {
    pub fn save_bot_settings(
        &self,
        project_id: &str,
        bot_id: &str,
        previous: &BotSettings,
        next: &BotSettings,
    ) -> Result<BotSettingsSave, DbError> {
        let changed = self.connection().execute(
            "UPDATE project_bots SET instructions = ?5, delegation = ?6
             WHERE project_id = ?1 AND id = ?2 AND coordinator = 0
             AND instructions = ?3 AND delegation = ?4",
            params![
                project_id,
                bot_id,
                previous.instructions,
                previous.delegation.as_str(),
                next.instructions,
                next.delegation.as_str()
            ],
        )?;
        Ok(match self.get(project_id, bot_id)? {
            Some(bot) if bot.coordinator => BotSettingsSave::Missing,
            Some(bot) if changed == 1 => BotSettingsSave::Saved(bot),
            Some(bot) => BotSettingsSave::Stale(bot),
            None => BotSettingsSave::Missing,
        })
    }
}
