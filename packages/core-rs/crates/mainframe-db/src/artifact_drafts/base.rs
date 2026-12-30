use mainframe_types::time::now_iso8601;
use rusqlite::{Connection, Row, params};
use serde::{Deserialize, Serialize};

use super::{Draft, load, lookup};
use crate::{DatabaseManager, DbError};

/// The published Cloud version a private draft continues from. Metadata only, never an access grant.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Base {
    pub cloud_project_id: String,
    pub membership_id: String,
    pub artifact_id: String,
    pub version: i64,
}

impl Base {
    fn same_artifact(&self, other: &Self) -> bool {
        self.cloud_project_id == other.cloud_project_id
            && self.membership_id == other.membership_id
            && self.artifact_id == other.artifact_id
    }
}

/// Where an imported draft comes from.
pub struct Origin {
    pub base: Base,
    /// The draft starts with the files of `base` itself, not of an older version being restored.
    pub same_files: bool,
}

/// The draft's revision now, and the one that was published. An edit can land between the two.
pub struct Revisions {
    pub current: i64,
    pub published: i64,
}

pub enum Publish {
    Marked(Box<Draft>),
    Stale,
    /// The draft already continues another artifact, or a later version of this one.
    Retarget,
}

pub(super) fn from_row(row: &Row<'_>, start: usize) -> rusqlite::Result<Option<Base>> {
    let Some(cloud_project_id) = row.get::<_, Option<String>>(start)? else {
        return Ok(None);
    };
    Ok(Some(Base {
        cloud_project_id,
        membership_id: row.get(start + 1)?,
        artifact_id: row.get(start + 2)?,
        version: row.get(start + 3)?,
    }))
}

pub(super) fn store(
    db: &Connection,
    draft: &str,
    base: &Base,
    published_revision: Option<i64>,
) -> Result<(), DbError> {
    db.execute(
        "INSERT INTO artifact_draft_bases
         (draft_id, cloud_project_id, membership_id, artifact_id, version, published_revision)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(draft_id) DO UPDATE SET version = excluded.version,
             published_revision = excluded.published_revision",
        params![
            draft,
            base.cloud_project_id,
            base.membership_id,
            base.artifact_id,
            base.version,
            published_revision
        ],
    )?;
    Ok(())
}

/// Records that a person published the draft as `base`, so later publishing targets it.
pub fn mark_published(
    db: &DatabaseManager,
    project: &str,
    id: &str,
    revisions: Revisions,
    base: &Base,
) -> Result<Publish, DbError> {
    let tx = db.connection().unchecked_transaction()?;
    let current = lookup(&tx, project, id)?;
    if current.revision != revisions.current {
        return Ok(Publish::Stale);
    }
    if let Some(known) = &current.base
        && (!known.same_artifact(base) || known.version > base.version)
    {
        return Ok(Publish::Retarget);
    }
    store(&tx, id, base, Some(revisions.published))?;
    tx.execute(
        "UPDATE artifact_drafts SET updated_at = ? WHERE id = ?",
        params![now_iso8601(), id],
    )?;
    let draft = load(&tx, project, id)?;
    tx.commit()?;
    Ok(Publish::Marked(Box::new(draft)))
}
