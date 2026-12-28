//! `credentials` and `credential_signing_key` (migration 82): what is known
//! about each credential. The value stays in the credential store, in the slot
//! `label` names, and never reaches this database.

use icu_normalizer::ComposingNormalizerBorrowed;
use mainframe_types::credential::{CredentialAccess, CredentialPurpose};
use mainframe_types::time::now_iso8601;
use rusqlite::{Connection, Row, params};

use crate::DbError;
use crate::sql_types::{FromRow, JsonCol, SqlEnum, query_all, query_opt};

const SELECT: &str = "SELECT id, name, purpose, hosts, access, label, created_at, updated_at, \
     last_used_at FROM credentials";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CredentialRecord {
    pub id: String,
    pub name: String,
    pub purpose: CredentialPurpose,
    pub hosts: Vec<String>,
    pub access: CredentialAccess,
    pub label: String,
    pub created_at: String,
    pub updated_at: String,
    pub last_used_at: Option<String>,
}

impl FromRow for CredentialRecord {
    type Error = DbError;

    fn from_row(row: &Row<'_>) -> Result<Self, DbError> {
        Ok(Self {
            id: row.get(0)?,
            name: row.get(1)?,
            purpose: row.get::<_, SqlEnum<_>>(2)?.0,
            hosts: row.get::<_, JsonCol<_>>(3)?.0,
            access: row.get::<_, SqlEnum<_>>(4)?.0,
            label: row.get(5)?,
            created_at: row.get(6)?,
            updated_at: row.get(7)?,
            last_used_at: row.get(8)?,
        })
    }
}

/// The metadata of a credential about to be stored.
#[derive(Debug, Clone)]
pub struct NewCredential {
    pub id: String,
    pub name: String,
    pub purpose: CredentialPurpose,
    pub hosts: Vec<String>,
    pub access: CredentialAccess,
    pub label: String,
}

pub fn insert(db: &Connection, new: &NewCredential) -> Result<(), DbError> {
    let now = now_iso8601();
    db.execute(
        "INSERT INTO credentials (id, name, purpose, hosts, access, label, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
        params![
            new.id,
            new.name,
            SqlEnum(new.purpose),
            JsonCol(&new.hosts),
            SqlEnum(new.access),
            new.label,
            now
        ],
    )?;
    Ok(())
}

pub fn list(db: &Connection) -> Result<Vec<CredentialRecord>, DbError> {
    query_all(db, &format!("{SELECT} ORDER BY created_at, rowid"), [])
}

pub fn find(db: &Connection, id: &str) -> Result<Option<CredentialRecord>, DbError> {
    query_opt(db, &format!("{SELECT} WHERE id = ?"), [id])
}

/// An agent credential by id, or by name as [`agent_name_taken`] compares it. A
/// credential of another purpose is not found.
pub fn find_for_agent(db: &Connection, key: &str) -> Result<Option<CredentialRecord>, DbError> {
    let mut agents = for_agents(db)?;
    let name = folded(key);
    let found = agents
        .iter()
        .position(|one| one.id == key)
        .or_else(|| agents.iter().position(|one| folded(&one.name) == name));
    Ok(found.map(|at| agents.swap_remove(at)))
}

pub fn for_agents(db: &Connection) -> Result<Vec<CredentialRecord>, DbError> {
    let sql = format!("{SELECT} WHERE purpose = 'agent' ORDER BY created_at, rowid");
    query_all(db, &sql, [])
}

/// A name without the differences a person can miss: letter case, and several
/// ways to write the same letter.
fn folded(name: &str) -> String {
    let nfkc = ComposingNormalizerBorrowed::new_nfkc();
    let lower: String = nfkc
        .normalize(name)
        .chars()
        .flat_map(char::to_lowercase)
        .collect();
    nfkc.normalize(&lower).into_owned()
}

pub fn find_voice(db: &Connection) -> Result<Option<CredentialRecord>, DbError> {
    query_opt(db, &format!("{SELECT} WHERE purpose = 'voice'"), [])
}

/// Whether an agent credential other than `id` already has the name, or one
/// that looks like it.
pub fn agent_name_taken(db: &Connection, name: &str, id: &str) -> Result<bool, DbError> {
    let name = folded(name);
    let agents = for_agents(db)?;
    Ok(agents
        .iter()
        .any(|one| one.id != id && folded(&one.name) == name))
}

pub fn rename(db: &Connection, id: &str, name: &str) -> Result<bool, DbError> {
    let changed = db.execute(
        "UPDATE credentials SET name = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, name, now_iso8601()],
    )?;
    Ok(changed == 1)
}

pub fn set_rules(
    db: &Connection,
    id: &str,
    hosts: &[String],
    access: CredentialAccess,
) -> Result<bool, DbError> {
    let changed = db.execute(
        "UPDATE credentials SET hosts = ?2, access = ?3, updated_at = ?4 WHERE id = ?1",
        params![id, JsonCol(hosts), SqlEnum(access), now_iso8601()],
    )?;
    Ok(changed == 1)
}

pub fn note_value_replaced(db: &Connection, id: &str) -> Result<(), DbError> {
    db.execute(
        "UPDATE credentials SET updated_at = ?2 WHERE id = ?1",
        params![id, now_iso8601()],
    )?;
    Ok(())
}

pub fn note_used(db: &Connection, id: &str) -> Result<(), DbError> {
    db.execute(
        "UPDATE credentials SET last_used_at = ?2 WHERE id = ?1",
        params![id, now_iso8601()],
    )?;
    Ok(())
}

/// Removes the credential with its grants.
pub fn delete(db: &Connection, id: &str) -> Result<bool, DbError> {
    Ok(db.execute("DELETE FROM credentials WHERE id = ?", [id])? == 1)
}

/// Makes the automation credentials match the `labels` the credential store
/// holds. Known labels keep their row.
pub fn sync_automation_labels(db: &Connection, labels: &[String]) -> Result<(), DbError> {
    let tx = db.unchecked_transaction()?;
    tx.execute(
        "DELETE FROM credentials WHERE purpose = 'automation'
         AND label NOT IN (SELECT value FROM json_each(?1))",
        [serde_json::to_string(labels)?],
    )?;
    for label in labels {
        insert_automation(&tx, label)?;
    }
    tx.commit()?;
    Ok(())
}

/// Records a save of an automation label, new or replaced.
pub fn note_automation_saved(db: &Connection, label: &str) -> Result<(), DbError> {
    if !insert_automation(db, label)? {
        db.execute(
            "UPDATE credentials SET updated_at = ?2 WHERE label = ?1 AND purpose = 'automation'",
            params![label, now_iso8601()],
        )?;
    }
    Ok(())
}

pub fn note_automation_used(db: &Connection, label: &str) -> Result<(), DbError> {
    db.execute(
        "UPDATE credentials SET last_used_at = ?2 WHERE label = ?1 AND purpose = 'automation'",
        params![label, now_iso8601()],
    )?;
    Ok(())
}

pub fn delete_automation(db: &Connection, label: &str) -> Result<(), DbError> {
    db.execute(
        "DELETE FROM credentials WHERE label = ? AND purpose = 'automation'",
        [label],
    )?;
    Ok(())
}

fn insert_automation(db: &Connection, label: &str) -> Result<bool, DbError> {
    let added = db.execute(
        "INSERT INTO credentials (id, name, purpose, hosts, access, label, created_at, updated_at)
         VALUES (?1, ?2, 'automation', '[]', 'read_write', ?2, ?3, ?3)
         ON CONFLICT(label) DO NOTHING",
        params![nanoid::nanoid!(), label, now_iso8601()],
    )?;
    Ok(added == 1)
}

/// The registered public key (base64) and when it was registered.
pub fn signing_key(db: &Connection) -> Result<Option<(String, String)>, DbError> {
    query_opt::<KeyRow>(
        db,
        "SELECT public_key, registered_at FROM credential_signing_key",
        [],
    )
    .map(|row| row.map(|KeyRow(key, at)| (key, at)))
}

struct KeyRow(String, String);

impl FromRow for KeyRow {
    type Error = DbError;

    fn from_row(row: &Row<'_>) -> Result<Self, DbError> {
        Ok(Self(row.get(0)?, row.get(1)?))
    }
}

/// Registers the first key; `false` when there already is one.
pub fn register_signing_key(db: &Connection, public_key: &str) -> Result<bool, DbError> {
    let added = db.execute(
        "INSERT INTO credential_signing_key (singleton, public_key, registered_at)
         VALUES (1, ?1, ?2) ON CONFLICT(singleton) DO NOTHING",
        params![public_key, now_iso8601()],
    )?;
    Ok(added == 1)
}

/// Forgets the key with every grant it approved, so that the next one
/// registers as the first. Says whether there was a key.
pub fn reset_signing_key(db: &Connection) -> Result<bool, DbError> {
    let tx = db.unchecked_transaction()?;
    tx.execute("DELETE FROM credential_approvals", [])?;
    let removed = tx.execute("DELETE FROM credential_signing_key", [])? > 0;
    tx.commit()?;
    Ok(removed)
}

pub fn replace_signing_key(db: &Connection, public_key: &str) -> Result<(), DbError> {
    db.execute(
        "UPDATE credential_signing_key SET public_key = ?1, registered_at = ?2",
        params![public_key, now_iso8601()],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_that_looks_like_another_is_taken() {
        let conn = &Connection::open_in_memory().unwrap();
        crate::migrations::run_migrations(conn, crate::migrations::LATEST_VERSION).unwrap();
        let new = NewCredential {
            id: "c1".into(),
            name: "B\u{fc}ro API".into(),
            purpose: CredentialPurpose::Agent,
            hosts: vec!["api.example.com".into()],
            access: CredentialAccess::Read,
            label: "credential:c1".into(),
        };
        insert(conn, &new).unwrap();
        for (name, same) in [
            ("b\u{fc}ro api", true),
            ("BU\u{308}RO API", true),
            ("B\u{fc}ro \u{ff21}\u{ff30}\u{ff29}", true),
            ("Buro API", false),
        ] {
            let taken = agent_name_taken(conn, name, "c2").unwrap();
            assert_eq!(taken, same, "{name}");
            let found = find_for_agent(conn, name).unwrap();
            assert_eq!(found.is_some(), same, "{name}");
            assert!(!agent_name_taken(conn, name, "c1").unwrap());
        }
    }
}
