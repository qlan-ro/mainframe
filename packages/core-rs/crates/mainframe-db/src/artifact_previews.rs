//! What the person on this worker allows one version of an interactive preview to do.
//! Everything is off until they turn it on, and a row names exactly one version.

use std::collections::BTreeMap;

use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::{DatabaseManager, DbError, artifact_drafts};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Draft,
    Published,
}

impl Kind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Draft => "draft",
            Self::Published => "published",
        }
    }
}

/// A draft revision, or a published version, as one local project shows it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Target {
    pub project: String,
    pub kind: Kind,
    pub id: String,
    pub version: i64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Permissions {
    pub network: bool,
    pub saved_data: bool,
    pub actions: bool,
}

#[derive(Default)]
pub struct Grant {
    pub permissions: Permissions,
    /// What the page saved, as a JSON object of strings.
    pub data: Option<String>,
}

const KEY: &str = "project_id = ?1 AND kind = ?2 AND artifact_id = ?3 AND version = ?4";

/// Whether the target can be shown now. A draft must still be at that revision.
fn current(db: &DatabaseManager, target: &Target) -> Result<bool, DbError> {
    match target.kind {
        Kind::Draft => {
            let draft = artifact_drafts::find(db, &target.project, &target.id)?;
            Ok(draft.revision == target.version)
        }
        Kind::Published if db.projects.get(&target.project)?.is_some() => Ok(true),
        Kind::Published => Err(DbError::NotFound {
            entity: "Project",
            id: target.project.clone(),
        }),
    }
}

/// The grant for exactly this version, or `None` when the draft has moved on.
pub fn get(db: &DatabaseManager, target: &Target) -> Result<Option<Grant>, DbError> {
    if !current(db, target)? {
        return Ok(None);
    }
    let sql = format!(
        "SELECT network, saved_data, actions, data FROM artifact_preview_permissions WHERE {KEY}"
    );
    let key = params![
        target.project,
        target.kind.as_str(),
        target.id,
        target.version
    ];
    let grant = db
        .connection()
        .query_row(&sql, key, |row| {
            Ok(Grant {
                permissions: Permissions {
                    network: row.get(0)?,
                    saved_data: row.get(1)?,
                    actions: row.get(2)?,
                },
                data: row.get(3)?,
            })
        })
        .optional()?;
    Ok(Some(grant.unwrap_or_default()))
}

/// Replaces the whole grant. Turning saved data off erases what the page saved.
pub fn set(db: &DatabaseManager, target: &Target, allow: Permissions) -> Result<bool, DbError> {
    if !current(db, target)? {
        return Ok(false);
    }
    db.connection().execute(
        "INSERT INTO artifact_preview_permissions
         (project_id, kind, artifact_id, version, network, saved_data, actions)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(project_id, kind, artifact_id, version) DO UPDATE SET
         network = excluded.network, saved_data = excluded.saved_data, actions = excluded.actions,
         data = CASE WHEN excluded.saved_data THEN data END",
        params![
            target.project,
            target.kind.as_str(),
            target.id,
            target.version,
            allow.network,
            allow.saved_data,
            allow.actions
        ],
    )?;
    if target.kind == Kind::Draft {
        db.connection().execute(
            "DELETE FROM artifact_preview_permissions
             WHERE project_id = ? AND kind = 'draft' AND artifact_id = ? AND version < ?",
            params![target.project, target.id, target.version],
        )?;
    }
    Ok(true)
}

pub const MAX_SAVED_BYTES: usize = 1024 * 1024;

pub fn save_data(
    db: &DatabaseManager,
    target: &Target,
    changes: BTreeMap<String, Option<String>>,
) -> Result<bool, DbError> {
    let tx = db.connection().unchecked_transaction()?;
    let Some(grant) = get(db, target)?.filter(|grant| grant.permissions.saved_data) else {
        return Ok(false);
    };
    let mut entries: BTreeMap<String, String> =
        serde_json::from_str(grant.data.as_deref().unwrap_or("{}"))?;
    for (key, value) in changes {
        if let Some(value) = value {
            entries.insert(key, value);
        } else {
            entries.remove(&key);
        }
    }
    let data = serde_json::to_string(&entries)?;
    if data.len() > MAX_SAVED_BYTES {
        return Err(DbError::Invalid("This page can save up to 1 MB.".into()));
    }
    let sql =
        format!("UPDATE artifact_preview_permissions SET data = ?5 WHERE {KEY} AND saved_data");
    let changed = tx.execute(
        &sql,
        params![
            target.project,
            target.kind.as_str(),
            target.id,
            target.version,
            data
        ],
    )?;
    tx.commit()?;
    Ok(changed == 1)
}
