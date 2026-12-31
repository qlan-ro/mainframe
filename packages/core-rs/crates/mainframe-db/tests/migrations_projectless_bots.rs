use super::*;
use mainframe_types::chat::NO_PROJECT_ID;

/// A database of an earlier `version` with one project and `seed`, opened by this one.
fn upgraded_from(version: i64, seed: &str) -> (tempfile::TempDir, mainframe_db::DatabaseManager) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("mainframe.db");
    let db = Connection::open(&path).unwrap();
    run_migrations(&db, version).unwrap();
    seed_project(&db);
    db.execute_batch(seed).unwrap();
    drop(db);
    let db = mainframe_db::DatabaseManager::open(&path).unwrap();
    (dir, db)
}

#[test]
fn coordinators_keep_atlas_beside_a_bot_without_a_project_called_coordinator() {
    let seed =
        "INSERT INTO personal_bots (id, name, created_at) VALUES ('mine', 'Coordinator', 'c');
             INSERT INTO project_bots (id, project_id, name, coordinator, created_at)
               VALUES ('lead', 'p1', 'Atlas', 1, 'c');";
    let (_dir, db) = upgraded_from(114, seed);
    db.connection()
        .execute_batch(
            "INSERT INTO projects (id, name, path, created_at, last_opened_at)
               VALUES ('later', 'Later', '/tmp/later', 'c', 'c')",
        )
        .unwrap();
    for project in ["p1", "later"] {
        let directory = db.project_bots.directory(project).unwrap();
        let names: Vec<_> = directory
            .bots
            .iter()
            .map(|b| (b.name.as_str(), b.coordinator))
            .collect();
        assert_eq!(names, [("Atlas", true)], "{project}");
    }
}

/// Finch has a copy in three projects and Wren was removed. Robin only ever had one project.
const COPIED_BOTS: &str = "INSERT INTO projects (id, name, path, created_at, last_opened_at) VALUES
      ('p2', 'Two', '/tmp/two', 'c', 'c'), ('p3', 'Three', '/tmp/three', 'c', 'c');
    INSERT INTO personal_bots (id, name, instructions, skills, delegation, adapter_id,
        model, created_at, memory, removed_at) VALUES
      ('finch', 'Finch', 'Review.', '[\"tone\"]', 'manual', 'claude', 'opus', 'c', 'Navy', NULL),
      ('wren', 'Wren', '', '[]', 'ask', NULL, NULL, 'c', '', 'gone');
    INSERT INTO chats (id, adapter_id, project_id, created_at, updated_at) VALUES
      ('home', 'claude', 'p1', 'c', 'c'), ('direct', 'claude', 'p1', 'c', 'c'),
      ('asked', 'claude', 'p2', 'c', 'c'), ('old', 'claude', 'p1', 'c', 'c');
    INSERT INTO project_bots (id, project_id, name, chat_id, created_at, personal_id,
        removed_at) VALUES
      ('f1', 'p1', 'Finch', 'direct', 'c', 'finch', NULL),
      ('f2', 'p2', 'Finch', NULL, 'c', 'finch', NULL),
      ('f3', 'p3', 'Finch', NULL, 'c', 'finch', NULL),
      ('w1', 'p1', 'Wren', 'old', 'c', 'wren', 'gone'),
      ('w2', 'p2', 'Wren', NULL, 'c', 'wren', 'gone'),
      ('own', 'p1', 'Robin', NULL, 'c', NULL, NULL);
    INSERT INTO project_bot_consults (bot_id, request_id, question, chat_id, created_at,
        home_chat_id, bot_name, accepted_at) VALUES
      ('f2', 'r', 'Q', 'asked', 'c', 'home', 'Finch', 'c'),
      ('f1', 'handoff:ran', 'Q', NULL, 'c', 'home', 'Finch', 'c');
    INSERT INTO project_handoff_proposals (id, bot_id, home_chat_id, question, status,
        created_at) VALUES
      ('waits', 'f3', 'home', 'Q1', 'pending', 'c'),
      ('ran', 'f1', 'home', 'Q2', 'approved', 'c'),
      ('stuck', 'f1', 'home', 'Q3', 'approved', 'c'),
      ('refused', 'w2', 'home', 'Q4', 'declined', 'c');";

#[test]
fn a_bot_of_every_project_becomes_one_bot_and_leaves_every_chat_readable() {
    let (_dir, db) = upgraded_from(115, COPIED_BOTS);
    let rows = "SELECT id || ' ' || project_id || ' ' || COALESCE(chat_id, '-') || ' ' ||
        CASE WHEN removed_at IS NULL THEN 'active' ELSE 'removed' END FROM project_bots
        WHERE coordinator = 0 ORDER BY id";
    assert_eq!(
        strings(db.connection(), rows),
        [
            "f1 p1 direct removed",
            "f2 p2 - removed",
            "finch mainframe-no-project - active",
            "own p1 - active",
            "w1 p1 old removed",
        ]
    );
    let [finch] = &db.project_bots.askable_bots(NO_PROJECT_ID).unwrap()[..] else {
        panic!("one bot without a project")
    };
    assert_eq!(
        (&*finch.instructions, &*finch.memory, &finch.skills[..]),
        ("Review.", "Navy", &["tone".to_owned()][..])
    );
    assert_eq!(
        (finch.adapter_id.as_deref(), finch.model.as_deref()),
        (Some("claude"), Some("opus"))
    );
    let proposals = "SELECT id || ' ' || bot_id || ' ' || status FROM project_handoff_proposals
        ORDER BY id";
    assert_eq!(
        strings(db.connection(), proposals),
        [
            "ran f1 approved",
            "stuck finch approved",
            "waits finch pending"
        ]
    );
    let removed = db.project_bots.directory("p1").unwrap().removed;
    assert_eq!(removed.len(), 2, "{removed:?}");
    let chats = "SELECT id FROM chats ORDER BY id";
    assert_eq!(
        strings(db.connection(), chats),
        ["asked", "direct", "home", "old"]
    );
    let gone = "SELECT name FROM sqlite_master WHERE sql LIKE '%personal_%'";
    assert!(strings(db.connection(), gone).is_empty());
}
