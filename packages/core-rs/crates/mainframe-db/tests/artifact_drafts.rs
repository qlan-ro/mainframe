#![allow(clippy::unwrap_used, reason = "Test fixtures and assertions")]

use mainframe_db::DatabaseManager;
use mainframe_db::artifact_drafts::{self, DraftFile};
use mainframe_db::migrations::run_migrations;
use rusqlite::Connection;

#[test]
fn upgrade_preserves_projects_and_reopening_restores_edited_bytes() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("worker.db");
    let legacy = Connection::open(&path).unwrap();
    run_migrations(&legacy, 50).unwrap();
    legacy
        .execute(
            "INSERT INTO projects (id, name, path, created_at, last_opened_at)
        VALUES ('p', 'Demo', '/demo', '2026-01-01', '2026-01-01')",
            [],
        )
        .unwrap();
    drop(legacy);

    let db = DatabaseManager::open(&path).unwrap();
    assert!(artifact_drafts::list(&db, "p").unwrap().is_empty());
    let file = |content| DraftFile {
        path: "image".into(),
        content,
    };
    let draft =
        artifact_drafts::create(&db, "p", "Logo", "image", vec![file(vec![1])], None).unwrap();
    let id = draft.summary.id;
    artifact_drafts::edit(&db, "p", &id, 1, vec![file(vec![0, 255])]).unwrap();
    drop(db);

    let reopened = DatabaseManager::open(&path).unwrap();
    let saved = artifact_drafts::get(&reopened, "p", &id).unwrap();
    assert_eq!(saved.summary.revision, 2);
    assert_eq!(saved.files[0].content, [0, 255]);
    reopened.projects.remove("p").unwrap();
    assert!(artifact_drafts::get(&reopened, "p", &id).is_err());
}

#[test]
fn upgrade_marks_only_drafts_without_a_base_as_local() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("worker.db");
    let legacy = Connection::open(&path).unwrap();
    run_migrations(&legacy, 66).unwrap();
    legacy
        .execute_batch(
            "INSERT INTO projects (id, name, path, created_at, last_opened_at)
                VALUES ('p', 'Demo', '/demo', '2026-01-01', '2026-01-01');
             INSERT INTO artifact_drafts (id, project_id, title, entrypoint, revision, created_at, updated_at)
                VALUES ('local', 'p', 'L', 'a', 1, '2026-01-01', '2026-01-01'),
                       ('based', 'p', 'B', 'a', 1, '2026-01-01', '2026-01-02');
             INSERT INTO artifact_draft_bases (draft_id, cloud_project_id, membership_id, artifact_id, version)
                VALUES ('based', 'cp', 'm', 'x', 1);",
        )
        .unwrap();
    drop(legacy);

    let db = DatabaseManager::open(&path).unwrap();
    let origins: Vec<_> = artifact_drafts::list(&db, "p")
        .unwrap()
        .into_iter()
        .map(|d| (d.id, d.locally_created, d.published_revision))
        .collect();
    let unknown = None;
    assert_eq!(
        origins,
        [
            ("based".to_owned(), false, unknown),
            ("local".to_owned(), true, unknown)
        ]
    );
}

#[test]
fn undoing_an_agents_change_makes_the_published_files_current_again() {
    use mainframe_db::artifact_drafts::{AgentWrite, Base, Publish, Revisions};

    let (db, project) = crate::support::memory_db();
    let files = |content: &[u8]| {
        let content = content.to_vec();
        vec![DraftFile {
            path: "a.html".into(),
            content,
        }]
    };
    let draft = artifact_drafts::create(&db, &project, "A", "a.html", files(b"1"), None).unwrap();
    let id = draft.summary.id;
    let base = Base {
        cloud_project_id: "cp".into(),
        membership_id: "m".into(),
        artifact_id: "a".into(),
        version: 1,
    };
    let revisions = Revisions {
        current: 1,
        published: 1,
    };
    let marked = artifact_drafts::mark_published(&db, &project, &id, revisions, &base).unwrap();
    assert!(matches!(marked, Publish::Marked(_)));
    let standing = || {
        let draft = artifact_drafts::find(&db, &project, &id).unwrap();
        (draft.revision, draft.published_revision)
    };
    let write = |expected_revision, content| AgentWrite {
        chat_id: "c",
        expected_revision,
        files: files(content),
        remove: Vec::new(),
    };
    artifact_drafts::write_as_agent(&db, &project, &id, &write(1, b"2")).unwrap();
    assert_eq!(standing(), (2, Some(1)));
    artifact_drafts::undo_agent_change(&db, &project, &id, 2).unwrap();
    assert_eq!(standing(), (3, Some(3)));
    artifact_drafts::edit(&db, &project, &id, 3, files(b"mine")).unwrap();
    artifact_drafts::write_as_agent(&db, &project, &id, &write(4, b"4")).unwrap();
    artifact_drafts::undo_agent_change(&db, &project, &id, 5).unwrap();
    assert_eq!(standing(), (6, Some(3)));
}

#[test]
fn deleting_a_draft_removes_everything_kept_for_it() {
    use mainframe_db::artifact_drafts::AgentWrite;
    use mainframe_db::artifact_previews::{self, Kind, Permissions, Target};

    let (db, project) = crate::support::memory_db();
    let file = |content: &[u8]| DraftFile {
        path: "a.html".into(),
        content: content.to_vec(),
    };
    let draft =
        artifact_drafts::create(&db, &project, "A", "a.html", vec![file(b"1")], None).unwrap();
    let id = draft.summary.id;
    let write = AgentWrite {
        chat_id: "c",
        expected_revision: 1,
        files: vec![file(b"2")],
        remove: Vec::new(),
    };
    artifact_drafts::write_as_agent(&db, &project, &id, &write).unwrap();
    let target = Target {
        project: project.clone(),
        kind: Kind::Draft,
        id: id.clone(),
        version: 2,
    };
    let allow = Permissions {
        network: true,
        ..Permissions::default()
    };
    assert!(artifact_previews::set(&db, &target, allow).unwrap());
    artifact_drafts::delete(&db, &project, &id).unwrap();
    for table in [
        "artifact_drafts",
        "artifact_draft_files",
        "artifact_draft_previous",
        "artifact_draft_previous_files",
        "artifact_preview_permissions",
    ] {
        let sql = format!("SELECT COUNT(*) FROM {table}");
        let left: i64 = db
            .connection()
            .query_row(&sql, [], |row| row.get(0))
            .unwrap();
        assert_eq!(left, 0, "{table}");
    }
}
