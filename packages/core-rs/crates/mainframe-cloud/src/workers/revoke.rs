use rusqlite::{Transaction, params};

use crate::error::ApiError;
use crate::store::now;

pub(crate) fn end_membership(tx: &Transaction<'_>, member: &str) -> Result<(), ApiError> {
    let mut stmt =
        tx.prepare("SELECT worker_id FROM live_worker_grants WHERE membership_id = ?1")?;
    let ids = stmt
        .query_map([member], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    for id in ids {
        revoke(tx, &id, member)?;
        tx.execute(
            "UPDATE project_workers SET revision = revision + 1 WHERE id = ?1",
            [&id],
        )?;
    }
    Ok(())
}

pub(super) fn retire(tx: &Transaction<'_>, worker: &str) -> Result<(), ApiError> {
    let ended = now();
    tx.execute(
        "UPDATE project_workers SET retired_at = ?2 WHERE id = ?1",
        params![worker, ended],
    )?;
    tx.execute(
        "UPDATE shares SET revoked_at = ?2 WHERE worker_id = ?1 AND revoked_at IS NULL",
        params![worker, ended],
    )?;
    Ok(())
}

pub(super) fn revoke(tx: &Transaction<'_>, worker: &str, member: &str) -> Result<(), ApiError> {
    let changed = tx.execute(
        "UPDATE worker_grants SET granted = 0
         WHERE worker_id = ?1 AND membership_id = ?2 AND granted = 1",
        [worker, member],
    )?;
    if changed == 0 {
        return Ok(());
    }
    tx.execute(
        "UPDATE shares SET revoked_at = ?3
         WHERE worker_id = ?1 AND owner_id = ?2 AND revoked_at IS NULL",
        params![worker, member, now()],
    )?;
    tx.execute(
        "INSERT INTO worker_share_exclusions (share_id, user_id)
         SELECT s.id, m.user_id FROM shares s JOIN memberships m ON m.id = ?2
         WHERE s.worker_id = ?1 AND s.revoked_at IS NULL AND (s.audience = 'project' OR EXISTS (
             SELECT 1 FROM share_recipients r WHERE r.share_id = s.id AND r.membership_id = ?2
         )) ON CONFLICT DO NOTHING",
        [worker, member],
    )?;
    remove_selection(tx, worker, member)
}

fn remove_selection(tx: &Transaction<'_>, worker: &str, member: &str) -> Result<(), ApiError> {
    tx.execute(
        "UPDATE shares SET revision = revision + 1, revoked_at = CASE WHEN NOT EXISTS (
            SELECT 1 FROM share_recipients r JOIN memberships m ON m.id = r.membership_id
            WHERE r.share_id = shares.id AND r.membership_id != ?2 AND m.ended_at IS NULL
         ) THEN ?3 END
         WHERE worker_id = ?1 AND revoked_at IS NULL AND audience = 'selected'
           AND id IN (SELECT share_id FROM share_recipients WHERE membership_id = ?2)",
        params![worker, member, now()],
    )?;
    tx.execute(
        "DELETE FROM share_recipients WHERE membership_id = ?2
         AND share_id IN (SELECT id FROM shares WHERE worker_id = ?1)",
        [worker, member],
    )?;
    Ok(())
}
