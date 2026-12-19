//! Writes to `github_pairs`. A write made after a network call is keyed on
//! the pair's whole identity, so it never lands on a pair that was unpaired or
//! re-paired meanwhile.

use mainframe_db::sql_types::{JsonCol, SqlEnum};
use rusqlite::types::ToSql;
use rusqlite::{Connection, params};

use super::{Pair, PairState};
use crate::PluginError;
use crate::context::PluginContext;
use crate::github_port::IssueState;
use crate::todos_github::reconcile::Baseline;

/// Rejects a duplicate `(project_id, owner, repo, issue_number)` via the
/// schema's `UNIQUE` index (AC4) — one issue pairs to at most one todo.
pub(crate) fn insert_pair_in(db: &Connection, pair: &Pair) -> rusqlite::Result<()> {
    db.execute(
        "INSERT INTO github_pairs
           (todo_id, project_id, owner, repo, issue_number, issue_url, pair_state, state_reason,
            base_title, base_body, base_state, base_labels, base_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        params![
            pair.todo_id,
            pair.project_id,
            pair.owner,
            pair.repo,
            pair.issue_number,
            pair.issue_url,
            SqlEnum(pair.pair_state),
            pair.state_reason,
            pair.base_title,
            pair.base_body,
            SqlEnum(pair.base_state),
            JsonCol(&pair.base_labels),
            pair.base_at,
            pair.created_at,
        ],
    )?;
    Ok(())
}

/// Inserts `pair` only while its task exists and the project is still
/// linked through `link_instance`; `false`, with nothing written, otherwise.
pub(crate) async fn insert_pair(
    ctx: &PluginContext,
    link_instance: &str,
    pair: &Pair,
) -> Result<bool, PluginError> {
    let (link_instance, pair) = (link_instance.to_string(), pair.clone());
    ctx.db()?
        .call_mut(move |db| {
            let transaction = db.transaction()?;
            let current = transaction.query_row(
                "SELECT EXISTS(SELECT 1 FROM todos WHERE id = ?)",
                [&pair.todo_id],
                |row| row.get::<_, bool>(0),
            )? && is_linked_in(&transaction, &pair.project_id, &link_instance)?;
            if current {
                insert_pair_in(&transaction, &pair)?;
                transaction.commit()?;
            }
            Ok(current)
        })
        .await
}

/// Overwrites the 3-way-diff baseline after a run reconciles this pair.
pub(crate) fn write_baseline_in(
    db: &Connection,
    todo_id: &str,
    baseline: &Baseline,
    at: &str,
) -> rusqlite::Result<()> {
    db.execute(
        "UPDATE github_pairs SET base_title = ?, base_body = ?, base_state = ?, base_labels = ?, base_at = ?
         WHERE todo_id = ?",
        params![
            baseline.title,
            baseline.body,
            SqlEnum(baseline.state),
            JsonCol(&baseline.labels),
            at,
            todo_id,
        ],
    )?;
    Ok(())
}

pub(crate) fn set_pair_state_in(
    db: &Connection,
    todo_id: &str,
    state: PairState,
    reason: Option<&str>,
) -> rusqlite::Result<()> {
    db.execute(
        "UPDATE github_pairs SET pair_state = ?, state_reason = ? WHERE todo_id = ?",
        params![SqlEnum(state), reason, todo_id],
    )?;
    Ok(())
}

/// Whether the project is still linked through the link row `instance_id`.
pub(crate) fn is_linked_in(
    db: &Connection,
    project_id: &str,
    instance_id: &str,
) -> rusqlite::Result<bool> {
    db.query_row(
        "SELECT EXISTS(SELECT 1 FROM github_links WHERE project_id = ? AND instance_id = ?)",
        params![project_id, instance_id],
        |row| row.get(0),
    )
}

/// Marks `pair`; `false` when it was unpaired or re-paired since it was read.
pub(crate) async fn set_pair_state(
    ctx: &PluginContext,
    pair: &Pair,
    state: PairState,
    reason: Option<&str>,
) -> Result<bool, PluginError> {
    let reason = reason.map(str::to_string);
    let set = "pair_state = ?, state_reason = ?";
    update_same_pair(
        ctx,
        pair,
        set,
        vec![Box::new(SqlEnum(state)), Box::new(reason)],
    )
    .await
}

/// Records the issue's state as agreed; `false` when `pair` was unpaired or
/// re-paired since it was read.
pub(crate) async fn set_base_state(
    ctx: &PluginContext,
    pair: &Pair,
    state: IssueState,
) -> Result<bool, PluginError> {
    update_same_pair(ctx, pair, "base_state = ?", vec![Box::new(SqlEnum(state))]).await
}

type Param = Box<dyn ToSql + Send>;

async fn update_same_pair(
    ctx: &PluginContext,
    pair: &Pair,
    set: &'static str,
    mut values: Vec<Param>,
) -> Result<bool, PluginError> {
    let identity: [Param; 4] = [
        Box::new(pair.todo_id.clone()),
        Box::new(pair.owner.clone()),
        Box::new(pair.repo.clone()),
        Box::new(pair.issue_number),
    ];
    values.extend(identity);
    let sql = format!(
        "UPDATE github_pairs SET {set} WHERE todo_id = ? AND owner = ? AND repo = ? AND issue_number = ?"
    );
    ctx.db()?
        .call(move |db| Ok(db.execute(&sql, rusqlite::params_from_iter(values))? == 1))
        .await
}

/// Unpairs one todo (AC26); the todo itself stays.
pub(crate) async fn delete_pair(ctx: &PluginContext, todo_id: &str) -> Result<(), PluginError> {
    let todo_id = todo_id.to_string();
    ctx.db()?
        .call(move |db| {
            db.execute("DELETE FROM github_pairs WHERE todo_id = ?", [todo_id])?;
            Ok(())
        })
        .await
}
