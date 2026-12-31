//! `delegated_tasks` (migration 32): one row per child chat an agent
//! delegated a task to. Lineage kind is derived from this table on read: a
//! row here makes a child `delegated`; otherwise `temporary = 1` is a side
//! chat and any other child a fork.
//!
//! A row with the role `session` (migration 113) is no task: it is the report an
//! ordinary chat owes the chat that started it. Only `list_awaited`, the reads
//! by id and the delivery queries see those.

use std::rc::Rc;

use mainframe_types::adapter::EffortLevel;
use mainframe_types::orchestration::{DelegatedTask, TaskDelivery, TaskRole, TaskStatus};
use rusqlite::{Connection, Row};

use crate::DbError;
use crate::chats::row::parse_effort;

/// The SQL list of task statuses that can still change (`queued`, `running`,
/// `waiting`): the complement of `TaskStatus::is_terminal`, which a test keeps
/// it equal to. A macro so `concat!` can splice it into constant queries.
macro_rules! open_task_statuses {
    () => {
        "('queued', 'running', 'waiting')"
    };
}
pub(crate) use open_task_statuses;

/// What tells a delegated task from a started chat's report.
macro_rules! is_task {
    () => {
        "role <> 'session'"
    };
}
pub(crate) use is_task;

const SELECT: &str = "SELECT id, parent_chat_id, child_chat_id, client_request_id, title, role, \
     status, depth, summary, error, cancel_reason, delivery, created_at, updated_at, completed_at, \
     effort FROM delegated_tasks";

#[derive(Clone)]
pub struct DelegatedTasksRepository {
    db: Rc<Connection>,
}

fn parse<T>(row: &Row<'_>, index: usize, f: fn(&str) -> Option<T>) -> rusqlite::Result<T> {
    let raw: String = row.get(index)?;
    f(&raw).ok_or_else(|| {
        rusqlite::Error::FromSqlConversionFailure(
            index,
            rusqlite::types::Type::Text,
            format!("unknown delegated task value {raw}").into(),
        )
    })
}

fn row_to_task(row: &Row<'_>) -> rusqlite::Result<DelegatedTask> {
    Ok(DelegatedTask {
        id: row.get(0)?,
        parent_chat_id: row.get(1)?,
        child_chat_id: row.get(2)?,
        client_request_id: row.get(3)?,
        title: row.get(4)?,
        role: parse(row, 5, TaskRole::parse)?,
        status: parse(row, 6, TaskStatus::parse)?,
        depth: row.get(7)?,
        summary: row.get(8)?,
        error: row.get(9)?,
        cancel_reason: row.get(10)?,
        delivery: parse(row, 11, TaskDelivery::parse)?,
        created_at: row.get(12)?,
        updated_at: row.get(13)?,
        completed_at: row.get(14)?,
        effort: parse_effort(row.get(15)?),
    })
}

impl DelegatedTasksRepository {
    #[must_use]
    pub fn new(db: Rc<Connection>) -> Self {
        Self { db }
    }

    pub fn insert(&self, task: &DelegatedTask) -> Result<(), DbError> {
        self.db.execute(
            "INSERT INTO delegated_tasks (id, parent_chat_id, child_chat_id, client_request_id, \
             title, role, status, depth, summary, error, cancel_reason, delivery, created_at, \
             updated_at, completed_at, effort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            rusqlite::params![
                task.id,
                task.parent_chat_id,
                task.child_chat_id,
                task.client_request_id,
                task.title,
                task.role.as_str(),
                task.status.as_str(),
                task.depth,
                task.summary,
                task.error,
                task.cancel_reason,
                task.delivery.as_str(),
                task.created_at,
                task.updated_at,
                task.completed_at,
                task.effort.map(EffortLevel::as_str),
            ],
        )?;
        Ok(())
    }

    /// Writes every mutable column of `task`. A delivery other than owed
    /// settles any steer attempt, so its record goes too.
    pub fn update(&self, task: &DelegatedTask) -> Result<(), DbError> {
        self.db.execute(
            "UPDATE delegated_tasks SET status = ?1, summary = ?2, error = ?3, cancel_reason = ?4, \
             delivery = ?5, updated_at = ?6, completed_at = ?7, effort = ?9, \
             steer_input_id = CASE WHEN ?5 = 'owed' THEN steer_input_id END WHERE id = ?8",
            rusqlite::params![
                task.status.as_str(),
                task.summary,
                task.error,
                task.cancel_reason,
                task.delivery.as_str(),
                task.updated_at,
                task.completed_at,
                task.id,
                task.effort.map(EffortLevel::as_str),
            ],
        )?;
        Ok(())
    }

    fn query(
        &self,
        clause: &str,
        params: &[&dyn rusqlite::ToSql],
    ) -> Result<Vec<DelegatedTask>, DbError> {
        let mut stmt = self.db.prepare(&format!("{SELECT} {clause}"))?;
        let rows = stmt.query_map(params, row_to_task)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn get(&self, id: &str) -> Result<Option<DelegatedTask>, DbError> {
        Ok(self.query("WHERE id = ?", &[&id])?.into_iter().next())
    }

    pub fn get_by_child(&self, child_chat_id: &str) -> Result<Option<DelegatedTask>, DbError> {
        Ok(self
            .query(
                concat!("WHERE child_chat_id = ? AND ", is_task!()),
                &[&child_chat_id],
            )?
            .into_iter()
            .next())
    }

    pub fn find_by_request(
        &self,
        parent_chat_id: &str,
        client_request_id: &str,
    ) -> Result<Option<DelegatedTask>, DbError> {
        Ok(self
            .query(
                "WHERE parent_chat_id = ? AND client_request_id = ?",
                &[&parent_chat_id, &client_request_id],
            )?
            .into_iter()
            .next())
    }

    /// The parent's tasks, newest first.
    pub fn list_by_parent(
        &self,
        parent_chat_id: &str,
        limit: u32,
    ) -> Result<Vec<DelegatedTask>, DbError> {
        self.query(
            concat!(
                "WHERE parent_chat_id = ? AND ",
                is_task!(),
                " ORDER BY created_at DESC, id DESC LIMIT ?"
            ),
            &[&parent_chat_id, &limit],
        )
    }

    pub fn list_nonterminal(&self) -> Result<Vec<DelegatedTask>, DbError> {
        self.query(
            concat!(
                "WHERE status IN ",
                open_task_statuses!(),
                " AND ",
                is_task!()
            ),
            &[],
        )
    }

    /// The tasks and reports `parent_chat_id` still waits for, oldest first:
    /// unfinished, or finished and not yet with it.
    pub fn list_awaited(&self, parent_chat_id: &str) -> Result<Vec<DelegatedTask>, DbError> {
        self.query(
            concat!(
                "WHERE parent_chat_id = ? AND (status IN ",
                open_task_statuses!(),
                " OR delivery IN ('owed', 'queued')) ORDER BY created_at, id"
            ),
            &[&parent_chat_id],
        )
    }

    pub fn list_owed(&self) -> Result<Vec<DelegatedTask>, DbError> {
        self.query("WHERE delivery = 'owed' ORDER BY completed_at, id", &[])
    }

    /// Records (or with `None` clears) the provider input these tasks'
    /// results were steered as.
    pub fn set_steer_attempt(
        &self,
        task_ids: &[String],
        input_id: Option<&str>,
    ) -> Result<(), DbError> {
        let mut stmt = self
            .db
            .prepare("UPDATE delegated_tasks SET steer_input_id = ? WHERE id = ?")?;
        for task_id in task_ids {
            stmt.execute(rusqlite::params![input_id, task_id])?;
        }
        Ok(())
    }

    /// Every owed task's recorded steer input, as `(task_id, input_id)`.
    pub fn list_owed_steer_attempts(&self) -> Result<Vec<(String, String)>, DbError> {
        let mut stmt = self.db.prepare(
            "SELECT id, steer_input_id FROM delegated_tasks \
             WHERE delivery = 'owed' AND steer_input_id IS NOT NULL ORDER BY id",
        )?;
        let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    /// Boot: the CLIs died with the previous daemon, so no live task can
    /// still finish. A started chat's report stays owed: nothing else tells
    /// the chat that waits for it. Returns how many were interrupted.
    pub fn interrupt_unfinished(&self, now: &str) -> Result<usize, DbError> {
        Ok(self.db.execute(
            concat!(
                "UPDATE delegated_tasks SET status = 'interrupted', \
                 delivery = CASE role WHEN 'session' THEN 'owed' ELSE 'dropped' END, \
                 error = COALESCE(error, CASE role \
                   WHEN 'session' THEN 'Mainframe restarted before this session finished.' \
                   ELSE 'The daemon restarted before the task finished.' END), \
                 updated_at = ?1, completed_at = ?1 WHERE status IN ",
                open_task_statuses!()
            ),
            [now],
        )?)
    }
}

#[cfg(test)]
mod tests {
    use mainframe_types::orchestration::TaskStatus;

    #[test]
    fn open_task_statuses_are_exactly_the_non_terminal_ones() {
        let all = [
            TaskStatus::Queued,
            TaskStatus::Running,
            TaskStatus::Waiting,
            TaskStatus::Completed,
            TaskStatus::Failed,
            TaskStatus::Cancelled,
            TaskStatus::Interrupted,
        ];
        let open: Vec<String> = all
            .into_iter()
            .filter(|status| !status.is_terminal())
            .map(|status| format!("'{}'", status.as_str()))
            .collect();
        assert_eq!(open_task_statuses!(), format!("({})", open.join(", ")));
    }
}
