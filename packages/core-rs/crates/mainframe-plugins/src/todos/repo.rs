//! Typed reads and writes for the `todos` table, all through the plugin's
//! SQLite actor. A write that also stamps the GitHub touch map commits both
//! in one transaction.

use mainframe_db::sql_types::{JsonCol, query_all, query_opt};
use rusqlite::types::Value as SqlValue;
use rusqlite::{Connection, params};

use super::input::{CreateTodo, PatchTodo};
use super::types::{DROP_OLD_REASON, Todo, TodoResolution};
use crate::PluginError;
use crate::context::PluginContext;
use crate::todos_github::touch;

/// Reads the mark and inserts in one statement, so no other writer can slip in between.
const INSERT: &str = "INSERT INTO todos (id, number, project_id, title, body, status, type, priority, labels, assignees, milestone, dependencies, order_index, created_at, updated_at, request_id, source) \
     VALUES (?1, COALESCE((SELECT last_number FROM todo_numbers WHERE project_id = ?2), 0) + 1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, ?12, ?12, ?13, ?14) \
     RETURNING number";

pub(crate) fn fetch_in(db: &Connection, id: &str) -> Result<Option<Todo>, PluginError> {
    query_opt(db, "SELECT * FROM todos WHERE id = ?", [id])
}

pub(crate) async fn fetch(ctx: &PluginContext, id: &str) -> Result<Option<Todo>, PluginError> {
    let id = id.to_string();
    ctx.db()?.call(move |db| fetch_in(db, &id)).await
}

pub(super) async fn exists(ctx: &PluginContext, id: &str) -> Result<bool, PluginError> {
    Ok(fetch(ctx, id).await?.is_some())
}

pub(super) async fn list(ctx: &PluginContext, project_id: &str) -> Result<Vec<Todo>, PluginError> {
    let project_id = project_id.to_string();
    ctx.db()?
        .call(move |db| {
            query_all(
                db,
                "SELECT * FROM todos WHERE project_id = ? ORDER BY status, order_index, created_at",
                [project_id],
            )
        })
        .await
}

/// Resolve a todo's dependency numbers within its project, skipping missing ones.
pub(super) async fn dependencies(
    ctx: &PluginContext,
    todo: &Todo,
) -> Result<Vec<Todo>, PluginError> {
    let project_id = todo.project_id.clone();
    let numbers = todo.dependencies.clone();
    ctx.db()?
        .call(move |db| {
            let mut found = Vec::new();
            for number in numbers {
                let todo = query_opt(
                    db,
                    "SELECT * FROM todos WHERE number = ? AND project_id = ?",
                    params![number, project_id],
                )?;
                found.extend(todo);
            }
            Ok(found)
        })
        .await
}

/// Inserts a todo with the next number in its project and returns that
/// number. A number is never issued twice, even after a delete. Stamps nothing.
pub(crate) fn insert_row(
    db: &Connection,
    id: &str,
    input: &CreateTodo,
    now: &str,
) -> rusqlite::Result<i64> {
    db.query_row(
        INSERT,
        params![
            id,
            input.project_id,
            input.title,
            input.body,
            input.status.as_str(),
            input.type_field.as_str(),
            input.priority.as_str(),
            JsonCol(&input.labels),
            JsonCol(&input.assignees),
            input.milestone,
            JsonCol(&input.dependencies),
            now,
            input.request_id,
            input.source.as_ref().map(JsonCol),
        ],
        |row| row.get(0),
    )
}

/// Inserts a todo created through the board, stamping every tracked field.
/// Returns the todo and whether it is new: a repeated request gets its first one.
pub(super) async fn insert(
    ctx: &PluginContext,
    id: &str,
    input: CreateTodo,
    now: &str,
) -> Result<(Todo, bool), PluginError> {
    let (id, now) = (id.to_string(), now.to_string());
    ctx.db()?
        .call_mut(move |db| {
            let transaction = db.transaction()?;
            let request = params![input.project_id, input.request_id];
            let made = "SELECT * FROM todos WHERE project_id = ? AND request_id = ?";
            if let Some(first) = query_opt(&transaction, made, request)? {
                return Ok((first, false));
            }
            insert_row(&transaction, &id, &input, &now)?;
            touch::stamp_create(&transaction, &id, &now)?;
            let todo = fetch_in(&transaction, &id)?
                .ok_or(PluginError::Invariant("inserted row not found"))?;
            transaction.commit()?;
            Ok((todo, true))
        })
        .await
}

/// Returns false when a field the editor saw has changed since.
pub(super) async fn update(
    ctx: &PluginContext,
    existing: &Todo,
    patch: &PatchTodo,
    now: &str,
) -> Result<bool, PluginError> {
    let (sets, mut values) = assignments(patch, now)?;
    values.push(SqlValue::Text(existing.id.clone()));
    let sql = format!("UPDATE todos SET {} WHERE id = ?", sets.join(", "));
    let (existing, patch, now) = (existing.clone(), patch.clone(), now.to_string());
    ctx.db()?
        .call_mut(move |db| {
            let transaction = db.transaction()?;
            if !patch.expected.is_empty() {
                let current = serde_json::to_value(fetch_in(&transaction, &existing.id)?)?;
                if patch
                    .expected
                    .iter()
                    .any(|(key, value)| current.get(key) != Some(value))
                {
                    return Ok(false);
                }
            }
            transaction.execute(&sql, rusqlite::params_from_iter(values))?;
            touch::stamp_patch(&transaction, &existing, &patch, &now)?;
            transaction.commit()?;
            Ok(true)
        })
        .await
}

type Assignments = (Vec<&'static str>, Vec<SqlValue>);

fn assignments(patch: &PatchTodo, now: &str) -> Result<Assignments, PluginError> {
    let mut sets = vec!["updated_at = ?"];
    let mut values = vec![SqlValue::Text(now.to_string())];
    let mut set = |column: &'static str, value: &str| {
        sets.push(column);
        values.push(SqlValue::Text(value.to_string()));
    };
    if let Some(title) = &patch.title {
        set("title = ?", title);
    }
    if let Some(body) = &patch.body {
        set("body = ?", body);
    }
    if let Some(status) = &patch.status {
        set("status = ?", status.as_str());
    }
    let completes = patch.completes();
    let kind = patch.type_field.as_ref();
    let kind = kind.filter(|kind| !(completes && kind.is_old_reason()));
    if let Some(kind) = kind {
        set("type = ?", kind.as_str());
    }
    if let Some(priority) = &patch.priority {
        set("priority = ?", priority.as_str());
    }
    if let Some(labels) = &patch.labels {
        set("labels = ?", &serde_json::to_string(labels)?);
    }
    if let Some(assignees) = &patch.assignees {
        set("assignees = ?", &serde_json::to_string(assignees)?);
    }
    if let Some(milestone) = &patch.milestone {
        set("milestone = ?", milestone);
    }
    if let Some(dependencies) = &patch.dependencies {
        set("dependencies = ?", &serde_json::to_string(dependencies)?);
    }
    if completes && kind.is_none() {
        sets.push(DROP_OLD_REASON);
    }
    if let Some(resolution) = &patch.resolution {
        sets.push("resolution = ?");
        values.push(stored_reason(resolution.as_ref()));
    }
    Ok((sets, values))
}

fn stored_reason(resolution: Option<&TodoResolution>) -> SqlValue {
    resolution.map_or(SqlValue::Null, |reason| {
        SqlValue::Text(reason.as_str().to_owned())
    })
}

/// Removes the todo with its touch stamps and GitHub pair row.
pub(super) async fn delete(ctx: &PluginContext, id: &str) -> Result<(), PluginError> {
    let id = id.to_string();
    ctx.db()?
        .call_mut(move |db| {
            let transaction = db.transaction()?;
            touch::clear_for_todo(&transaction, &id)?;
            transaction.execute("DELETE FROM github_pairs WHERE todo_id = ?", [&id])?;
            transaction.execute("DELETE FROM todos WHERE id = ?", [&id])?;
            transaction.commit()?;
            Ok(())
        })
        .await
}
