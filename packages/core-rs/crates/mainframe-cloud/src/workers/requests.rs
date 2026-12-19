use rusqlite::{OptionalExtension, Transaction, params};

use crate::access::Access;
use crate::error::ApiError;
use crate::validate::client_id;

pub(super) struct Change<'a> {
    pub request_id: &'a str,
    pub revision: i64,
    pub grant: Option<(&'a str, bool)>,
}

pub(super) fn reused() -> ApiError {
    ApiError::conflict(
        "request_id_reused",
        "This requestId belongs to a different worker change.",
    )
}

impl Change<'_> {
    pub fn previous(
        &self,
        tx: &Transaction<'_>,
        access: &Access,
    ) -> Result<Option<String>, ApiError> {
        client_id("requestId", self.request_id)?;
        let (member, granted) = self.grant.unzip();
        let previous = tx
            .query_row(
                "SELECT worker_id, revision = ?3 AND membership_id IS ?4 AND granted IS ?5
                 FROM worker_requests WHERE actor_id = ?1 AND request_id = ?2",
                params![
                    access.membership_id(),
                    self.request_id,
                    self.revision,
                    member,
                    granted
                ],
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, bool>(1)?)),
            )
            .optional()?;
        match previous {
            Some((_, false)) => Err(reused()),
            Some((id, true)) => Ok(Some(id)),
            None => Ok(None),
        }
    }

    pub fn record(&self, tx: &Transaction<'_>, access: &Access, id: &str) -> Result<(), ApiError> {
        let (member, granted) = self.grant.unzip();
        tx.execute(
            "INSERT INTO worker_requests (actor_id, request_id, worker_id, revision, membership_id, granted)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![access.membership_id(), self.request_id, id, self.revision, member, granted],
        )?;
        Ok(())
    }
}
