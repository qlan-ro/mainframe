//! Local document store: round trip, revision checks, atomic replacement,
//! path validation, and project isolation through the storage selection.
//! Filesystem containment is in `tests_containment`.
#![cfg(unix)]

use std::io::Read as _;
use std::path::Path;
use std::sync::Arc;

use super::local::Probe;
use super::{
    DocumentError, DocumentPath, LocalDocumentStore, ProjectDocumentStore, Revision, WriteCondition,
};
use crate::todos::tests::setup;

fn doc(path: &str) -> DocumentPath {
    DocumentPath::parse(path).unwrap()
}

fn store(root: &Path) -> LocalDocumentStore {
    LocalDocumentStore::writable(root.join("docs"))
}

#[tokio::test]
async fn documents_round_trip_through_create_read_replace_and_list() {
    let dir = tempfile::tempdir().unwrap();
    let store = store(dir.path());
    assert!(store.list().await.unwrap().is_empty());

    let path = doc("plans/storage.md");
    let first = store
        .write(&path, "# Plan\n", &WriteCondition::Absent)
        .await
        .unwrap();
    assert_eq!(first, Revision::of(b"# Plan\n"));
    let read = store.read(&path).await.unwrap();
    assert_eq!(
        (read.content.as_str(), &read.revision),
        ("# Plan\n", &first)
    );

    let second = store
        .write(&path, "# Plan v2\n", &WriteCondition::Matches(first))
        .await
        .unwrap();
    assert_eq!(store.read(&path).await.unwrap().content, "# Plan v2\n");
    store
        .write(&doc("a.md"), "a", &WriteCondition::Absent)
        .await
        .unwrap();
    std::fs::write(dir.path().join("docs/plans/notes.txt"), "skip").unwrap();
    let listed = store.list().await.unwrap();
    let summary = listed
        .iter()
        .map(|entry| {
            (
                entry.path.as_str(),
                entry.revision.clone(),
                entry.size_bytes,
            )
        })
        .collect::<Vec<_>>();
    assert_eq!(
        summary,
        [
            ("a.md", Revision::of(b"a"), 1),
            ("plans/storage.md", second, 10)
        ]
    );
}

#[tokio::test]
async fn a_stale_revision_is_rejected_and_the_document_kept() {
    let dir = tempfile::tempdir().unwrap();
    let store = store(dir.path());
    let path = doc("spec.md");
    let base = store
        .write(&path, "one", &WriteCondition::Absent)
        .await
        .unwrap();
    let latest = store
        .write(&path, "two", &WriteCondition::Matches(base.clone()))
        .await
        .unwrap();

    let stale = store
        .write(&path, "three", &WriteCondition::Matches(base))
        .await;
    assert!(
        matches!(&stale, Err(DocumentError::Conflict { current: Some(current) }) if *current == latest),
        "{stale:?}"
    );
    let exists = store.write(&path, "four", &WriteCondition::Absent).await;
    assert!(matches!(
        exists,
        Err(DocumentError::Conflict { current: Some(_) })
    ));
    let missing = store
        .write(&doc("new.md"), "x", &WriteCondition::Matches(latest))
        .await;
    assert!(matches!(
        missing,
        Err(DocumentError::Conflict { current: None })
    ));
    assert_eq!(store.read(&path).await.unwrap().content, "two");
}

#[tokio::test]
async fn a_failed_directory_sync_reports_the_published_revision() {
    let dir = tempfile::tempdir().unwrap();
    let (store, unsynced) = (store(dir.path()), store(dir.path()));
    let unsynced = unsynced.with_probe(Probe::failing_dir_sync());
    let path = doc("spec.md");
    let base = store
        .write(&path, "one", &WriteCondition::Absent)
        .await
        .unwrap();

    let replaced = unsynced
        .write(&path, "two", &WriteCondition::Matches(base.clone()))
        .await;
    let Err(DocumentError::Unsynced { revision, .. }) = replaced else {
        panic!("{replaced:?}");
    };
    assert_eq!(revision, Revision::of(b"two"));
    assert_eq!(store.read(&path).await.unwrap().content, "two");
    // A retry on the old revision conflicts; the reported one reconciles.
    let retry = store
        .write(&path, "two", &WriteCondition::Matches(base))
        .await;
    assert!(
        matches!(&retry, Err(DocumentError::Conflict { current: Some(current) }) if *current == revision),
        "{retry:?}"
    );
    store
        .write(&path, "three", &WriteCondition::Matches(revision))
        .await
        .unwrap();

    let created = unsynced
        .write(&doc("new.md"), "new", &WriteCondition::Absent)
        .await;
    assert!(
        matches!(&created, Err(DocumentError::Unsynced { revision, .. }) if *revision == Revision::of(b"new")),
        "{created:?}"
    );
    assert_eq!(store.read(&doc("new.md")).await.unwrap().content, "new");
}

#[tokio::test]
async fn parallel_writers_on_one_revision_have_exactly_one_winner() {
    let dir = tempfile::tempdir().unwrap();
    let store = Arc::new(store(dir.path()));
    let path = doc("lane.md");
    let base = store
        .write(&path, "base", &WriteCondition::Absent)
        .await
        .unwrap();
    let writers = (0..8).map(|n| {
        let (store, path, base) = (Arc::clone(&store), path.clone(), base.clone());
        tokio::spawn(async move {
            store
                .write(&path, &format!("edit {n}"), &WriteCondition::Matches(base))
                .await
        })
    });
    let mut results = Vec::new();
    for writer in writers {
        results.push(writer.await.unwrap());
    }
    assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1);
    assert!(
        results
            .iter()
            .filter_map(|r| r.as_ref().err())
            .all(|err| matches!(err, DocumentError::Conflict { .. }))
    );
}

#[tokio::test]
async fn replacement_swaps_the_whole_file_and_leaves_no_temporary_files() {
    let dir = tempfile::tempdir().unwrap();
    let store = store(dir.path());
    let path = doc("report.md");
    let base = store
        .write(&path, "old body", &WriteCondition::Absent)
        .await
        .unwrap();
    let file = dir.path().join("docs/report.md");
    let mut reader = std::fs::File::open(&file).unwrap();

    store
        .write(&path, "new body", &WriteCondition::Matches(base))
        .await
        .unwrap();

    // A reader that opened the old document still sees all of it: the new one
    // was renamed into place, not written over the old bytes.
    let mut seen = String::new();
    reader.read_to_string(&mut seen).unwrap();
    assert_eq!(seen, "old body");
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "new body");
    let names = std::fs::read_dir(dir.path().join("docs"))
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect::<Vec<_>>();
    assert_eq!(names, ["report.md"]);
}

#[test]
fn paths_that_could_leave_the_root_are_rejected() {
    for raw in [
        "",
        ".md",
        "../escape.md",
        "plans/../../escape.md",
        "/etc/passwd.md",
        "plans//x.md",
        "plans/./x.md",
        ".hidden.md",
        "plans/.git/x.md",
        "plans\\x.md",
        "C:/x.md",
        "x\0.md",
        "notes.txt",
        "plans/",
    ] {
        assert!(
            matches!(DocumentPath::parse(raw), Err(DocumentError::InvalidPath(_))),
            "{raw:?}"
        );
    }
    assert_eq!(doc("plans/2026/x.md").as_str(), "plans/2026/x.md");
}

#[tokio::test]
async fn non_utf8_documents_are_refused() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("docs")).unwrap();
    std::fs::write(dir.path().join("docs/binary.md"), [0xff, 0xfe]).unwrap();
    let read = store(dir.path()).read(&doc("binary.md")).await;
    assert!(matches!(read, Err(DocumentError::NotText)));
}

#[tokio::test]
async fn each_project_sees_only_its_own_documents() {
    let h = setup().await;
    let p1 = h.ctx.projects.documents("p1").unwrap();
    let p2 = h.ctx.projects.documents("p2").unwrap();
    p1.write(&doc("notes.md"), "p1 notes", &WriteCondition::Absent)
        .await
        .unwrap();

    assert!(matches!(
        p2.read(&doc("notes.md")).await,
        Err(DocumentError::NotFound)
    ));
    assert!(p2.list().await.unwrap().is_empty());
    assert_eq!(p1.list().await.unwrap().len(), 1);
    assert!(matches!(
        h.ctx.projects.documents("../p1"),
        Err(DocumentError::InvalidProject(_))
    ));
}

#[tokio::test]
async fn existing_markdown_is_served_read_only_in_place() {
    let h = setup().await;
    let dir = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(dir.path().join("plans")).unwrap();
    std::fs::write(dir.path().join("plans/old.md"), "kept").unwrap();
    let existing = h.ctx.projects.existing_documents(dir.path()).unwrap();

    assert_eq!(
        existing.read(&doc("plans/old.md")).await.unwrap().content,
        "kept"
    );
    let write = existing
        .write(&doc("plans/new.md"), "x", &WriteCondition::Absent)
        .await;
    assert!(matches!(write, Err(DocumentError::ReadOnly)));
    assert!(!dir.path().join("plans/new.md").exists());
    assert!(matches!(
        h.ctx
            .projects
            .existing_documents(Path::new("relative/docs")),
        Err(DocumentError::InvalidPath(_))
    ));
}
