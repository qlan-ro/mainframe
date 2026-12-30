//! The upgrade from a database that predates the high-water mark protects
//! every number something still refers to.

use serde_json::{Value, json};

use super::number_tests::raw;
use super::repo;
use crate::test_support::Harness;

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
            "reserved past a live number above i32",
            todo_row("a", 2147483647, "P", "[2147483648]"),
            2147483649,
        ),
        (
            "contiguous reserved run",
            todo_row("a", 2147483647, "P", "[2147483649,2147483648]"),
            2147483650,
        ),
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
        let h = upgraded(&fixture).await;
        let todo = h.create_todo(json!({ "title": "after upgrade" })).await;
        assert_eq!(todo["number"], json!(next), "{case}");
    }
}

/// A version 2 database holding `fixture` (project `P` is the harness
/// project) plus another project's rows, upgraded to the current version.
async fn upgraded(fixture: &str) -> Harness {
    let seed = Harness::new().await;
    downgrade_to_v2(&seed).await;
    let dir = std::sync::Arc::new(tempfile::tempdir().unwrap());
    std::fs::create_dir_all(dir.path().join("plugins/todos")).unwrap();
    let path = dir.path().join("plugins/todos/data.db");
    seed.ctx
        .db()
        .unwrap()
        .call(move |db| {
            db.execute("VACUUM INTO ?", [path.to_str().unwrap()])?;
            Ok(())
        })
        .await
        .unwrap();
    let src = rusqlite::Connection::open(dir.path().join("plugins/todos/data.db")).unwrap();
    src.execute_batch(&fixture.replace("?1", "'P'")).unwrap();
    src.execute_batch(&todo_row("o", 50, "other", "[60]"))
        .unwrap();
    let mut h = Harness::open(dir, &[mainframe_types::plugin::PluginCapability::Storage])
        .await
        .unwrap();
    h.project = "P".into();
    h
}

async fn downgrade_to_v2(h: &Harness) {
    let triggers = "SELECT json_quote(name) FROM sqlite_master WHERE type = 'trigger'";
    for name in h.sql(triggers, &[]).await {
        raw(h, &format!("DROP TRIGGER {}", name.as_str().unwrap()))
            .await
            .unwrap();
    }
    for table in ["todo_numbers", "todo_reserved_numbers"] {
        let drop = format!("DROP TABLE IF EXISTS {table}");
        raw(h, &drop).await.unwrap();
    }
    for newer in [
        "DROP INDEX todos_request",
        "ALTER TABLE todos DROP COLUMN resolution",
        "ALTER TABLE todos DROP COLUMN request_id",
        "ALTER TABLE todos DROP COLUMN source",
        "ALTER TABLE github_pairs DROP COLUMN base_reason",
        "PRAGMA user_version = 2",
    ] {
        raw(h, newer).await.unwrap();
    }
}

/// A dependency above i32::MAX keeps its own number without moving the mark
/// there: allocation passes it by, and no writer can take it.
#[tokio::test]
async fn a_reserved_dependency_is_skipped_and_never_issued() {
    let h = upgraded(&todo_row("a", 10, "P", "[2147483648,9007199254740991]")).await;
    let next = h.create_todo(json!({ "title": "next" })).await;
    assert_eq!(next["number"], json!(11), "the reservation moved the mark");

    let insert = "INSERT INTO todos (id, number, project_id, title, created_at, updated_at)
        VALUES ('x', 2147483648, ?1, 'X', 'c', 'c')";
    let error = raw(&h, insert).await.unwrap_err();
    assert!(error.contains("todo number already issued"), "{error}");

    let near = "UPDATE todo_numbers SET last_number = 2147483646 WHERE project_id = ?1";
    raw(&h, near).await.unwrap();
    let issued = [
        h.create_todo(json!({ "title": "below" })).await,
        h.create_todo(json!({ "title": "past" })).await,
    ];
    let numbers: Vec<Value> = issued.iter().map(|todo| todo["number"].clone()).collect();
    assert_eq!(numbers, [json!(2147483647_i64), json!(2147483649_i64)]);

    let a = repo::fetch(&h.ctx, "a").await.unwrap().unwrap();
    let resolved: Vec<i64> = repo::dependencies(&h.ctx, &a)
        .await
        .unwrap()
        .iter()
        .map(|todo| todo.number)
        .collect();
    assert!(resolved.is_empty(), "#10 now depends on {resolved:?}");
}
