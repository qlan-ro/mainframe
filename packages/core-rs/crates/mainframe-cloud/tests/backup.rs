use crate::support::{Client, Harness, ISSUES, NORTHWIND, person};
use mainframe_cloud::{CloudStore, backup, router};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::{
    fs,
    path::Path,
    sync::atomic::{AtomicBool, AtomicUsize, Ordering::SeqCst},
};

const CONTENT: &str = "aGVsbG8gZnJvbSBhIHN0b3JlZCBmaWxl";

fn bundle(number: usize) -> Value {
    json!({"requestId":format!("artifact-{number}"), "expectedVersion":0, "note":"", "bundle":{
        "title":format!("Report {number}"), "entrypoint":"index.html",
        "files":[{"path":"index.html", "contentBase64":CONTENT.repeat(2000)}]
    }})
}

async fn write(client: &Client, number: usize) {
    let issue = json!({"title":format!("Issue {number}"), "requestId":format!("issue-{number}")});
    client.post(ISSUES, issue).await.data();
    client
        .post(&format!("{NORTHWIND}/artifacts"), bundle(number))
        .await
        .data();
}

fn count(path: &Path, table: &str) -> usize {
    let conn = Connection::open(path).unwrap();
    conn.query_row(&format!("SELECT count(*) FROM {table}"), [], |row| {
        row.get::<_, u32>(0)
    })
    .unwrap() as usize
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_copy_taken_during_writes_restores_every_finished_write() {
    let h = Harness::new();
    let james = h.client(&person("James"));
    james.create_northwind().await.data();
    let (written, done) = (AtomicUsize::new(0), AtomicBool::new(false));
    let copy = h.dir.path().join("copy.db");
    let writer = async {
        while !done.load(SeqCst) {
            write(&james, written.load(SeqCst)).await;
            written.fetch_add(1, SeqCst);
        }
    };
    let copier = async {
        while written.load(SeqCst) < 20 {
            tokio::task::yield_now().await;
        }
        let before = written.load(SeqCst);
        let (source, target) = (h.db_path(), copy.clone());
        let result = tokio::task::spawn_blocking(move || backup::create(&source, &target)).await;
        let after = written.load(SeqCst);
        done.store(true, SeqCst);
        result.unwrap().unwrap();
        (before, after)
    };
    let ((), (before, after)) = tokio::join!(writer, copier);
    assert!(after > before, "no write finished while the copy ran");

    let restored = tempfile::tempdir().unwrap();
    let target = restored.path().join("cloud.db");
    assert_eq!(backup::restore(&copy, &target, "now").unwrap(), None);
    backup::verify(&target).unwrap();
    let issues = count(&target, "issues");
    assert!(
        (before..=after + 1).contains(&issues),
        "{before}..={after}: {issues}"
    );
    let store = CloudStore::open(&target).unwrap();
    let app = Client::of(router(store)).with_member(&person("James"));
    assert_eq!(app.list(ISSUES).await.len(), issues);
    let artifacts = app.list(&format!("{NORTHWIND}/artifacts")).await;
    assert!(artifacts.len() >= before && artifacts.len() + 1 >= issues);
    let id = artifacts[0]["id"].as_str().unwrap();
    let stored = app
        .get(&format!("{NORTHWIND}/artifacts/{id}/versions/1"))
        .await;
    assert!(stored.data().to_string().contains(&CONTENT.repeat(2000)));
    write(&app, usize::MAX).await;
}

#[tokio::test]
async fn a_restore_keeps_the_replaced_files_and_drops_their_log() {
    let h = Harness::new();
    let james = h.client(&person("James"));
    james.create_northwind().await.data();
    let copy = h.dir.path().join("copy.db");
    backup::create(&h.db_path(), &copy).unwrap();
    write(&james, 1).await;
    let replaced = backup::restore(&copy, &h.db_path(), "now")
        .unwrap()
        .unwrap();
    assert_eq!(count(&h.db_path(), "issues"), 0);
    assert_eq!(count(&replaced, "issues"), 1);
    assert_eq!(count(&copy, "issues"), 0);
}

#[tokio::test]
async fn a_restore_ends_every_session() {
    let h = Harness::new();
    h.store.sign_in(person("James")).await.unwrap();
    let copy = h.dir.path().join("copy.db");
    backup::create(&h.db_path(), &copy).unwrap();
    backup::restore(&copy, &h.db_path(), "now").unwrap();
    for table in ["sessions", "refresh_tokens"] {
        assert_eq!(count(&copy, table), 1, "{table}");
        assert_eq!(count(&h.db_path(), table), 0, "{table}");
    }
    assert_eq!(count(&h.db_path(), "users"), 1);
}

#[tokio::test]
async fn a_copy_from_before_sessions_restores() {
    let h = Harness::new();
    h.client(&person("James")).create_northwind().await.data();
    let copy = h.dir.path().join("copy.db");
    backup::create(&h.db_path(), &copy).unwrap();
    let old = Connection::open(&copy).unwrap();
    old.execute_batch("DROP TABLE refresh_tokens; DROP TABLE sessions; PRAGMA user_version = 12;")
        .unwrap();
    drop(old);
    backup::restore(&copy, &h.db_path(), "now").unwrap();
    assert_eq!(count(&h.db_path(), "projects"), 1);
}

#[tokio::test]
async fn damaged_foreign_and_newer_files_never_replace_the_database() {
    let h = Harness::new();
    h.client(&person("James")).create_northwind().await.data();
    let bad = |name: &str| h.dir.path().join(name);
    let good = bad("good.db");
    backup::create(&h.db_path(), &good).unwrap();
    assert!(matches!(
        backup::create(&h.db_path(), &good),
        Err(backup::BackupError::Exists(_))
    ));
    let mut bytes = fs::read(&good).unwrap();
    let middle = bytes.len() / 2;
    bytes[middle..].fill(0xff);
    fs::write(bad("damaged.db"), bytes).unwrap();
    fs::write(bad("text.db"), "not a database, only some text").unwrap();
    fs::write(bad("empty.db"), "").unwrap();
    fs::copy(&good, bad("newer.db")).unwrap();
    let newer = Connection::open(bad("newer.db")).unwrap();
    newer.pragma_update(None, "user_version", 999).unwrap();
    drop(newer);
    for name in ["damaged.db", "text.db", "empty.db", "newer.db"] {
        assert!(backup::verify(&bad(name)).is_err(), "{name}");
        assert!(
            backup::restore(&bad(name), &h.db_path(), "now").is_err(),
            "{name}"
        );
    }
    assert_eq!(count(&h.db_path(), "projects"), 1);
    assert!(!bad("cloud.db.partial").exists());
}

#[test]
fn pruning_keeps_the_newest_copies_and_unrelated_files() {
    let dir = tempfile::tempdir().unwrap();
    for name in [
        "cloud-1.db",
        "cloud-3.db",
        "cloud-2.db",
        "cloud-0.txt",
        "other.db",
    ] {
        fs::write(dir.path().join(name), "").unwrap();
    }
    assert_eq!(backup::prune(dir.path(), 2).unwrap(), 1);
    assert!(!dir.path().join("cloud-1.db").exists());
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 4);
}
