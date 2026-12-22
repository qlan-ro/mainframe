use crate::{DatabaseManager, DbError};
use rusqlite::{Connection, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Copy, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Scope {
    Ended,
    Archived,
    Delegated,
    Runs,
    Orphans,
    Todos,
}

#[derive(Default, Serialize)]
pub struct Plan {
    pub chats: BTreeMap<String, ChatRecord>,
    pub runs: BTreeMap<String, i64>,
    pub todos: BTreeMap<String, String>,
}

#[derive(Serialize)]
pub struct ChatRecord {
    run: Option<String>,
    status: String,
    updated: String,
    pub delegated: bool,
    parent: Option<String>,
}

impl ChatRecord {
    pub fn archived(&self) -> bool {
        self.status == "archived"
    }

    fn matches(&self, scope: Scope) -> bool {
        match scope {
            Scope::Ended => !self.delegated && self.status == "ended",
            Scope::Archived => !self.delegated && self.archived(),
            Scope::Delegated => self.delegated,
            Scope::Runs | Scope::Orphans => self.run.is_some(),
            Scope::Todos => false,
        }
    }
}

fn candidates(
    db: &Connection,
    scope: Scope,
    days: u32,
    protected: &impl Fn(&str) -> bool,
) -> Result<Plan, DbError> {
    let mut plan = Plan::default();
    if scope == Scope::Todos {
        let mut stmt = db.prepare(include_str!("cleanup/todos.sql"))?;
        plan.todos = stmt
            .query_map([days], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<_, _>>()?;
        return Ok(plan);
    }
    select_chats(db, scope, days, protected, &mut plan)?;
    Ok(plan)
}

fn blocked_runs(
    db: &Connection,
    scope: Scope,
    days: u32,
    plan: &mut Plan,
) -> Result<BTreeSet<String>, DbError> {
    let mut blocked = BTreeSet::new();
    if scope == Scope::Runs {
        let mut stmt = db.prepare(include_str!("cleanup/runs.sql"))?;
        plan.runs = stmt
            .query_map([days], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<_, _>>()?;
    } else if scope == Scope::Orphans {
        let mut stmt = db.prepare("SELECT id FROM automation_runs")?;
        blocked = stmt
            .query_map([], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
    }
    Ok(blocked)
}

fn select_chats(
    db: &Connection,
    scope: Scope,
    days: u32,
    protected: &impl Fn(&str) -> bool,
    plan: &mut Plan,
) -> Result<(), DbError> {
    let managed = matches!(scope, Scope::Runs | Scope::Orphans);
    let mut blocked = blocked_runs(db, scope, days, plan)?;
    let mut stmt = db.prepare(include_str!("cleanup/chats.sql"))?;
    let mut rows = stmt.query(params![days, managed])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let chat = ChatRecord {
            run: row.get(1)?,
            status: row.get(2)?,
            updated: row.get(3)?,
            delegated: row.get(4)?,
            parent: row.get(6)?,
        };
        if !chat.matches(scope) {
            continue;
        }
        if !row.get::<_, bool>(5)?
            || protected(&id)
            || (chat.delegated && !managed && chat.parent.as_deref().is_some_and(protected))
        {
            if let Some(run) = chat.run {
                blocked.insert(run);
            }
            continue;
        }
        plan.chats.insert(id, chat);
    }
    plan.runs.retain(|id, _| !blocked.contains(id));
    plan.chats.retain(|_, chat| {
        chat.run.as_ref().is_none_or(|run| {
            !run.is_empty()
                && !blocked.contains(run)
                && (scope == Scope::Orphans || plan.runs.contains_key(run))
        })
    });
    Ok(())
}

fn apply(db: &DatabaseManager, plan: &Plan) -> Result<(), DbError> {
    let conn = db.connection();
    for id in plan.chats.keys() {
        if !db.chats.mark_deleted(id)? {
            return Err(DbError::Invariant("Chat changed during cleanup".into()));
        }
    }
    for id in plan.runs.keys() {
        conn.execute("INSERT INTO retired_triggers (automation_id,trigger_dedup_key)
            SELECT automation_id,trigger_dedup_key FROM automation_runs WHERE id=? AND trigger_dedup_key IS NOT NULL",[id])?;
        conn.execute("DELETE FROM automation_runs WHERE id=?", [id])?;
    }
    for id in plan.todos.keys() {
        conn.execute("DELETE FROM github_touch WHERE todo_id=?", [id])?;
        conn.execute("DELETE FROM todos WHERE id=?", [id])?;
    }
    Ok(())
}

pub fn cleanup(
    db: &DatabaseManager,
    scope: Scope,
    days: u32,
    protected: impl Fn(&str) -> bool,
    execute: bool,
    confirm: impl FnOnce(&Plan) -> Result<bool, DbError>,
) -> Result<Plan, DbError> {
    let behavior = if execute {
        TransactionBehavior::Immediate
    } else {
        TransactionBehavior::Deferred
    };
    let tx = Transaction::new_unchecked(db.connection(), behavior)?;
    let plan = candidates(&tx, scope, days, &protected)?;
    if execute && confirm(&plan)? {
        apply(db, &plan)?;
    }
    tx.commit()?;
    Ok(plan)
}
