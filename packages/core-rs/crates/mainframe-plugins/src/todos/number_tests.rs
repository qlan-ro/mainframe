//! A todo number is issued once per project: deletes, raw writers and the
//! upgrade from a database that predates the high-water mark never hand it out
//! again.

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
async fn raw(h: &Harness, sql: &str) -> Result<usize, String> {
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
    for (case, sql) in [
        ("MAX(number)+1 after a delete", insert(max_plus_one)),
        ("a number a live todo holds", insert("1")),
        (
            "renumbering onto a deleted number",
            "UPDATE todos SET number = 2 WHERE number = 1 AND project_id = ?1".into(),
        ),
    ] {
        let error = raw(&h, &sql).await.unwrap_err();
        assert!(
            error.contains("todo number already issued"),
            "{case}: {error}"
        );
    }

    let raw_number = h.sql(DOCUMENTED_INSERT, &[&h.project]).await;
    assert_eq!(raw_number, [json!(3)]);
    let next = h.create_todo(json!({ "title": "after raw" })).await;
    assert_eq!(next["number"], json!(4), "the raw insert advanced the mark");
}

fn todo_row(id: &str, number: u32, project: &str, dependencies: &str) -> String {
    format!(
        "INSERT INTO todos (id, number, project_id, title, dependencies, created_at, updated_at)
         VALUES ('{id}', {number}, '{project}', 'T', '{dependencies}', 'c', 'c');"
    )
}

fn report_row(number: u32) -> String {
    format!(
        "INSERT INTO github_runs (id, project_id, started_at, finished_at) VALUES ('r', ?1, 's', 'f');
         INSERT INTO github_report_rows (id, run_id, todo_id, todo_number, todo_title, issue_number,
           field, winner, rule, winning_value, replaced_value)
         VALUES ('rr', 'r', 'gone', {number}, 'T', 1, 'title', 'local', 'r', 'w', 'x');"
    )
}

/// Upgrade fixtures: (case, rows for project `P`, next number issued).
fn upgrade_cases() -> Vec<(&'static str, String, i64)> {
    let deps = |dependencies: &str| todo_row("a", 2, "P", dependencies);
    vec![
        ("highest number left", todo_row("a", 4, "P", "[]"), 5),
        (
            "dependency on a deleted todo",
            todo_row("a", 1, "P", "[9]"),
            10,
        ),
        ("malformed dependencies", deps("not json"), 3),
        ("object instead of array", deps(r#"{"bad":9}"#), 3),
        ("scalar instead of array", deps("9"), 3),
        ("array with a non-integer", deps(r#"[9,"x"]"#), 3),
        ("array with a float", deps("[9.5]"), 3),
        (
            "array mixing a past-i64 integer",
            deps("[9,9223372036854775808]"),
            3,
        ),
        ("dependency at i32::MAX", deps("[2147483647]"), 2147483648),
        ("dependency past i32", deps("[2147483648]"), 3),
        (
            "dependency at the JS safe limit",
            deps("[9007199254740991]"),
            3,
        ),
        ("dependency at i64::MAX", deps("[9223372036854775807]"), 3),
        ("dependency past i64", deps("[9223372036854775808]"), 3),
        (
            "sync report row",
            format!("{}{}", todo_row("a", 1, "P", "[]"), report_row(7)),
            8,
        ),
    ]
}

/// A database at schema version 2 keeps no record of deleted numbers. The
/// upgrade seeds the mark from every number the project still shows.
#[tokio::test]
async fn the_upgrade_seeds_the_mark_from_numbers_still_in_use() {
    for (case, fixture, next) in upgrade_cases() {
        let h = Harness::new().await;
        let fixture = fixture.replace("'P'", "?1") + &todo_row("o", 50, "other", "[60]");
        downgrade_to_v2(&h).await;
        for statement in fixture
            .split_terminator(';')
            .filter(|s| !s.trim().is_empty())
        {
            raw(&h, statement).await.unwrap();
        }

        super::migrations::run(&h.ctx).await.unwrap();

        let todo = h.create_todo(json!({ "title": "after upgrade" })).await;
        assert_eq!(todo["number"], json!(next), "{case}");
    }
}

async fn downgrade_to_v2(h: &Harness) {
    let triggers = "SELECT json_quote(name) FROM sqlite_master WHERE type = 'trigger'";
    for name in h.sql(triggers, &[]).await {
        raw(h, &format!("DROP TRIGGER {}", name.as_str().unwrap()))
            .await
            .unwrap();
    }
    raw(h, "DROP TABLE IF EXISTS todo_numbers").await.unwrap();
    raw(h, "PRAGMA user_version = 2").await.unwrap();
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
        (
            "renumber to a real",
            "UPDATE todos SET number = 9007199254740992.0 WHERE number = 1 AND project_id = ?1"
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
