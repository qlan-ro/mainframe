use crate::DbError;
use mainframe_types::{
    moved_state::MovedState,
    private_fork::{ImportedRow, MovedCheckout},
    time::now_iso8601,
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, PartialEq, Eq)]
pub struct Contents {
    pub base: String,
    pub format: String,
    pub title: String,
    pub adapter_id: String,
    pub rows: Vec<ImportedRow>,
    /// The link of the owner's own worker it comes from.
    #[serde(default)]
    pub source: Option<String>,
    /// What the chat keeps, when its worker said so.
    #[serde(default)]
    pub state: Option<MovedState>,
    /// The task of a chat another member handed over, when they know it too.
    #[serde(default)]
    pub task_key: Option<String>,
    /// New files its owner left out.
    #[serde(default)]
    pub left_out: Vec<String>,
}

#[derive(PartialEq, Eq)]
pub struct Staging {
    pub move_id: String,
    pub project_id: String,
    pub fingerprint: String,
    pub root: String,
    pub worktree_dir: String,
    /// The branch the source had checked out.
    pub branch: Option<String>,
    /// What the agent does first here. Cleared when it is claimed for sending.
    pub next_step: Option<String>,
    pub contents: Option<Contents>,
    pub chat_id: Option<String>,
    /// Set when another member handed this chat over.
    pub offer: Option<Offer>,
}

/// The offer in Cloud, and Cloud's own project ID.
#[derive(Clone, PartialEq, Eq)]
pub struct Offer {
    pub id: String,
    pub project_id: String,
}

pub fn find(db: &Connection, project: &str, id: &str) -> Result<Option<Staging>, DbError> {
    let row = db.query_row(
        "SELECT fingerprint,root,worktree_dir,payload,chat_id,branch,next_step,offer_id,offer_project_id FROM continuations WHERE project_id=? AND move_id=?",
        [project,id],
        |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get::<_,Option<String>>(3)?,r.get(4)?,r.get(5)?,r.get(6)?,r.get::<_,Option<String>>(7)?.zip(r.get(8)?))),
    ).optional()?;
    let Some((fingerprint, root, worktree_dir, payload, chat_id, branch, next_step, offer)) = row
    else {
        return Ok(None);
    };
    Ok(Some(Staging {
        move_id: id.to_owned(),
        project_id: project.to_owned(),
        fingerprint,
        root,
        worktree_dir,
        chat_id,
        branch,
        next_step,
        offer: offer.map(|(id, project_id)| Offer { id, project_id }),
        contents: payload.map(|raw| serde_json::from_str(&raw)).transpose()?,
    }))
}

pub fn stage(db: &Connection, record: &Staging) -> Result<(), DbError> {
    let contents = record
        .contents
        .as_ref()
        .ok_or_else(|| DbError::Invalid("Missing continuation history".into()))?;
    db.execute(
        "INSERT INTO continuations(move_id,project_id,fingerprint,root,worktree_dir,payload,created_at,branch,next_step,offer_id,offer_project_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        params![record.move_id,record.project_id,record.fingerprint,record.root,record.worktree_dir,
          serde_json::to_string(contents)?,now_iso8601(),record.branch,record.next_step,
          record.offer.as_ref().map(|o| &o.id),record.offer.as_ref().map(|o| &o.project_id)],
    )?;
    Ok(())
}

pub fn discard(
    db: &Connection,
    project: &str,
    id: &str,
    fingerprint: &str,
) -> Result<bool, DbError> {
    Ok(db.execute(
        "DELETE FROM continuations WHERE project_id=? AND move_id=? AND fingerprint=? AND chat_id IS NULL",
        [project,id,fingerprint],
    )? == 1)
}

pub(crate) fn activate(
    db: &Connection,
    project: &str,
    chat_id: &str,
    checkout: &MovedCheckout,
) -> Result<(), DbError> {
    if db.execute(
       "UPDATE continuations SET chat_id=?,payload=NULL WHERE project_id=? AND move_id=? AND chat_id IS NULL",
       [chat_id,project,&checkout.move_id],
    )?!=1 {
        return Err(DbError::Invalid("The prepared continuation is no longer available.".into()));
    }
    db.execute(
        "UPDATE chats SET worktree_path=?, branch_name=? WHERE id=?",
        params![checkout.worktree_path, checkout.branch, chat_id],
    )?;
    Ok(())
}

/// Takes the next step of an activated move, so only one caller ever sends it.
pub fn claim_next_step(
    db: &Connection,
    project: &str,
    id: &str,
) -> Result<Option<String>, DbError> {
    let tx = db.unchecked_transaction()?;
    let step = tx
        .query_row(
            "SELECT next_step FROM continuations
             WHERE project_id=? AND move_id=? AND chat_id IS NOT NULL AND next_step IS NOT NULL",
            [project, id],
            |row| row.get(0),
        )
        .optional()?;
    tx.execute(
        "UPDATE continuations SET next_step=NULL
         WHERE project_id=? AND move_id=? AND chat_id IS NOT NULL",
        [project, id],
    )?;
    tx.commit()?;
    Ok(step)
}

/// Puts back a claimed step that certainly never reached the agent.
pub fn restore_next_step(
    db: &Connection,
    project: &str,
    id: &str,
    step: &str,
) -> Result<(), DbError> {
    db.execute(
        "UPDATE continuations SET next_step=? WHERE project_id=? AND move_id=?",
        [step, project, id],
    )?;
    Ok(())
}
