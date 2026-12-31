//! The face each bot gets when it is made, and the one its person picks later.

use mainframe_types::bot_face::BotFace;
use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::project_bots::ProjectBot;
use rusqlite::{Connection, params};

use crate::DbError;
use crate::project_bots::ProjectBotsRepository;

/// An active bot and the face it has.
pub(crate) struct Worn {
    pub project_id: String,
    pub coordinator: bool,
    pub face: BotFace,
}

/// A bot differs from the others of its project, a coordinator from the other projects' coordinators.
pub(crate) fn next_face(project_id: &str, coordinator: bool, active: &[Worn]) -> BotFace {
    if coordinator && project_id == NO_PROJECT_ID {
        return BotFace::Sunny;
    }
    let beside = |bot: &&Worn| {
        if coordinator {
            bot.coordinator && bot.project_id != NO_PROJECT_ID
        } else {
            bot.project_id == project_id
        }
    };
    let used: Vec<_> = active.iter().filter(beside).map(|bot| bot.face).collect();
    BotFace::least_used(&used)
}

fn worn(db: &Connection) -> Result<Vec<Worn>, DbError> {
    let mut stmt = db.prepare(
        "SELECT project_id, coordinator, face FROM project_bots WHERE removed_at IS NULL",
    )?;
    let rows = stmt.query_map([], |row| {
        let face: String = row.get(2)?;
        Ok(Worn {
            project_id: row.get(0)?,
            coordinator: row.get(1)?,
            face: BotFace::parse(&face).unwrap_or_default(),
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

impl ProjectBotsRepository {
    pub(crate) fn new_face(&self, project_id: &str, coordinator: bool) -> Result<BotFace, DbError> {
        Ok(next_face(
            project_id,
            coordinator,
            &worn(self.connection())?,
        ))
    }

    /// Gives an active bot the picked face. `None` when the project has no such bot.
    pub fn set_face(
        &self,
        project_id: &str,
        bot_id: &str,
        face: BotFace,
    ) -> Result<Option<ProjectBot>, DbError> {
        self.connection().execute(
            "UPDATE project_bots SET face = ?3 WHERE project_id = ?1 AND id = ?2 AND removed_at IS NULL",
            params![project_id, bot_id, face.as_str()],
        )?;
        self.get(project_id, bot_id)
    }
}

#[cfg(test)]
#[path = "bot_faces_tests.rs"]
mod tests;
