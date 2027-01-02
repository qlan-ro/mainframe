use rusqlite::{OptionalExtension, Row, Transaction};
use serde::Serialize;

use crate::ApiError;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Definition {
    id: String,
    project_id: String,
    worker_id: String,
    sandbox_id: String,
    audience_revision: i64,
    name: String,
    instructions: String,
    adapter_id: Option<String>,
    model: Option<String>,
    skills: Vec<String>,
    /// The worker still shows the conversations and refuses every message.
    removed: bool,
}

impl Definition {
    /// Counts the worker's own changes in, which also change who reads the bot's conversations.
    pub(super) fn on_worker(mut self, revision: i64) -> Self {
        self.audience_revision += revision;
        self
    }
}

/// `None` once the audience no longer includes the member.
pub(super) fn read(
    tx: &Transaction<'_>,
    project: &str,
    worker: &str,
    bot: &str,
    member: &str,
) -> Result<Option<Definition>, ApiError> {
    let read = |row: &Row<'_>| {
        let definition = Definition {
            id: bot.to_owned(),
            project_id: project.to_owned(),
            worker_id: worker.to_owned(),
            sandbox_id: row.get(0)?,
            name: row.get(1)?,
            instructions: row.get(2)?,
            adapter_id: row.get(3)?,
            model: row.get(4)?,
            audience_revision: row.get(5)?,
            removed: row.get(6)?,
            skills: Vec::new(),
        };
        Ok((definition, row.get::<_, String>(7)?))
    };
    let found = tx
        .query_row(
            "SELECT sandbox_id, name, instructions, adapter_id, model, audience_changes,
               removed_at IS NOT NULL, skills FROM shared_bots b
             JOIN shared_bot_viewers v ON v.bot_id = b.id AND v.membership_id = ?4
             WHERE b.id = ?1 AND b.project_id = ?2 AND b.worker_id = ?3",
            [bot, project, worker, member],
            read,
        )
        .optional()?;
    let Some((mut definition, skills)) = found else {
        return Ok(None);
    };
    definition.skills = serde_json::from_str(&skills).map_err(|_| ApiError::internal())?;
    Ok(Some(definition))
}
