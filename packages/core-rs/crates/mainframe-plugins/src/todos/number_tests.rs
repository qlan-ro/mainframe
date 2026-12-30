//! A todo number is issued once per project: deletes and raw writers never
//! hand it out again.

use axum::http::StatusCode;
use serde_json::{Value, json};

use super::repo;
use crate::test_support::Harness;

/// The single-statement allocation `docs/guides/issue-tracker.md` gives
/// writers outside the daemon.
const DOCUMENTED_INSERT: &str =
    "INSERT INTO todos (id, number, project_id, title, created_at, updated_at)
     VALUES ('raw', COALESCE((SELECT last_number FROM todo_numbers WHERE project_id = ?1), 0) + 1,
       ?1, 'Raw', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')
     RETURNING json_quote(number)";

async fn delete(h: &Harness, todo: &Value) {
    let request = format!("DELETE /todos/{}", todo["id"].as_str().unwrap());
    assert_eq!(
        h.call(&request, Value::Null).await.0,
        StatusCode::NO_CONTENT
    );
}

/// Creates `count` todos, the first depending on the last, and deletes one.
async fn created_then_deleted(h: &Harness, count: usize, deleted: usize) -> Vec<Value> {
    let mut todos = Vec::new();
    for i in 0..count {
        let dependencies = if i == 0 { json!([count]) } else { json!([]) };
        let fields = json!({ "title": format!("T{i}"), "dependencies": dependencies });
        todos.push(h.create_todo(fields).await);
    }
    delete(h, &todos[deleted]).await;
    todos
}

/// Runs `sql` with the harness project as `?1`, returning the error text.
pub(super) async fn raw(h: &Harness, sql: &str) -> Result<usize, String> {
    let (sql, project) = (sql.to_string(), h.project.clone());
    let run = move |db: &rusqlite::Connection| {
        let mut statement = db.prepare(&sql)?;
        match statement.parameter_count() {
            0 => Ok(statement.execute([])?),
            _ => Ok(statement.execute([&project])?),
        }
    };
    let outcome = h.ctx.db().unwrap().call(run).await;
    outcome.map_err(|error| error.to_string())
}

#[tokio::test]
async fn a_deleted_number_is_not_issued_again() {
    for (case, count, deleted, next) in [("highest deleted", 2, 1, 3), ("middle deleted", 3, 1, 4)]
    {
        let h = Harness::new().await;
        created_then_deleted(&h, count, deleted).await;
        let todo = h.create_todo(json!({ "title": "unrelated" })).await;
        assert_eq!(todo["number"], json!(next), "{case}");
    }
}

#[tokio::test]
async fn a_dependency_on_a_deleted_todo_does_not_move_to_a_new_one() {
    let h = Harness::new().await;
    let todos = created_then_deleted(&h, 2, 1).await;
    h.create_todo(json!({ "title": "unrelated" })).await;

    let first = repo::fetch(&h.ctx, todos[0]["id"].as_str().unwrap()).await;
    let first = first.unwrap().unwrap();
    let dependencies = repo::dependencies(&h.ctx, &first).await.unwrap();
    assert!(
        dependencies.is_empty(),
        "#1 now depends on {dependencies:?}"
    );
}

#[tokio::test]
async fn raw_writers_cannot_take_an_issued_number() {
    let h = Harness::new().await;
    created_then_deleted(&h, 2, 1).await;
    let insert = |number: &str| {
        format!(
            "INSERT INTO todos (id, number, project_id, title, created_at, updated_at)
             VALUES ('x', {number}, ?1, 'X', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')"
        )
    };
    let max_plus_one = "(SELECT COALESCE(MAX(number), 0) + 1 FROM todos WHERE project_id = ?1)";
    let (issued, out_of_range) = ("todo number already issued", "todo number out of range");
    for (case, sql, expected) in [
        ("MAX(number)+1 after a delete", insert(max_plus_one), issued),
        ("a number a live todo holds", insert("1"), issued),
        (
            "renumbering onto a deleted number",
            "UPDATE todos SET number = 2 WHERE number = 1 AND project_id = ?1".into(),
            issued,
        ),
        (
            "a fractional number above the mark",
            insert("3.5"),
            out_of_range,
        ),
    ] {
        let error = raw(&h, &sql).await.unwrap_err();
        assert!(error.contains(expected), "{case}: {error}");
    }

    let raw_number = h.sql(DOCUMENTED_INSERT, &[&h.project]).await;
    assert_eq!(raw_number, [json!(3)]);
    let next = h.create_todo(json!({ "title": "after raw" })).await;
    assert_eq!(next["number"], json!(4), "the raw insert advanced the mark");
}

#[tokio::test]
async fn a_rolled_back_insert_releases_its_number() {
    let h = Harness::new().await;
    h.create_todo(json!({ "title": "first" })).await;
    let (sql, project) = (DOCUMENTED_INSERT.to_string(), h.project.clone());
    let rolled_back = move |db: &mut rusqlite::Connection| {
        let transaction = db.transaction()?;
        let number: String = transaction.query_row(&sql, [&project], |row| row.get(0))?;
        Ok::<_, crate::PluginError>(number)
    };
    let number = h.ctx.db().unwrap().call_mut(rolled_back).await.unwrap();
    assert_eq!(number, "2");

    let next = h.create_todo(json!({ "title": "after rollback" })).await;
    assert_eq!(next["number"], json!(2));
}

/// Past 2^53 − 1 two numbers parse to the same JavaScript number in the UI.
#[tokio::test]
async fn numbers_stop_at_the_javascript_safe_integer_limit() {
    let h = Harness::new().await;
    h.create_todo(json!({ "title": "first" })).await;
    let near = "UPDATE todo_numbers SET last_number = 9007199254740990 WHERE project_id = ?1";
    raw(&h, near).await.unwrap();

    let last = h.create_todo(json!({ "title": "last" })).await;
    assert_eq!(last["number"], json!(9007199254740991_i64));
    for (case, sql) in [
        ("insert past the limit", DOCUMENTED_INSERT.to_string()),
        (
            "renumber past the limit",
            "UPDATE todos SET number = 9007199254740992 WHERE number = 1 AND project_id = ?1"
                .into(),
        ),
    ] {
        let error = raw(&h, &sql).await.unwrap_err();
        assert!(
            error.contains("todo number out of range"),
            "{case}: {error}"
        );
    }
    let stored = h
        .sql(
            "SELECT json_quote(COUNT(*)) FROM todos WHERE typeof(number) <> 'integer' OR number > 9007199254740991",
            &[],
        )
        .await;
    assert_eq!(stored, [json!(0)]);
}

/// SQLite refuses a transaction that read first and writes after another writer, without any wait.
#[tokio::test]
async fn a_transaction_keeps_other_writers_out_from_its_first_read() {
    let h = Harness::new().await;
    let path = h.sql(
        "SELECT json_quote(file) FROM pragma_database_list WHERE name = 'main'",
        &[],
    );
    let other = rusqlite::Connection::open(path.await[0].as_str().unwrap()).unwrap();
    other.busy_timeout(std::time::Duration::ZERO).unwrap();
    let write_meanwhile = move |db: &mut rusqlite::Connection| {
        let transaction = db.transaction()?;
        transaction.query_row("SELECT COUNT(*) FROM todos", [], |_| Ok(()))?;
        Ok::<_, crate::PluginError>(other.execute_batch("BEGIN IMMEDIATE"))
    };
    let db = h.ctx.db().unwrap();
    let written = db.call_mut(write_meanwhile).await.unwrap();
    assert!(written.unwrap_err().to_string().contains("locked"));
}
