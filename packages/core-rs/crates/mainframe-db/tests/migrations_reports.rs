use super::*;
use mainframe_types::project_bots::{COORDINATOR_INSTRUCTIONS, PERSONAL_ASSISTANT_INSTRUCTIONS};

const OLD_COORDINATOR: &str = "You are this project's coordinator. Help the user plan and track the project's work, answer directly when you can, and suggest which specialist to ask when a question needs one.";
const OLD_PERSONAL: &str = "Help the user organize their day. Ask which project they mean before handing off work. Only share the question they chose to send.";

#[test]
fn delegated_tasks_keep_every_column_when_the_table_is_rebuilt() {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db, 112).unwrap();
    seed_project(&db);
    db.execute_batch(
        "INSERT INTO chats (id, adapter_id, project_id, created_at, updated_at) VALUES
           ('a', 'claude', 'p1', 'c', 'c'), ('b', 'claude', 'p1', 'c', 'c');
         INSERT INTO delegated_tasks (id, parent_chat_id, child_chat_id, client_request_id, title,
           role, status, depth, summary, error, cancel_reason, delivery, created_at, updated_at,
           completed_at, steer_input_id, effort)
         VALUES ('t', 'a', 'b', 'key', 'T', 'review', 'completed', 2, 's', 'e', 'r', 'owed',
           'c', 'u', 'd', 'in', 'high');",
    )
    .unwrap();
    let read = "SELECT json_array(id, parent_chat_id, child_chat_id, client_request_id, title,
        role, status, depth, summary, error, cancel_reason, delivery, created_at, updated_at,
        completed_at, steer_input_id, effort) FROM delegated_tasks";
    let before = strings(&db, read);
    run_migrations(&db, LATEST_VERSION).unwrap();
    assert_eq!(strings(&db, read), before);
    db.execute("DELETE FROM chats WHERE id = 'b'", []).unwrap();
    assert!(strings(&db, read).is_empty());
}

#[test]
fn assistants_get_the_new_text_only_where_nobody_edited_the_old_one() {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db, 113).unwrap();
    seed_project(&db);
    let edited = format!("{OLD_COORDINATOR} Be brief.");
    for project in ["p2", "p3"] {
        db.execute(
            "INSERT INTO projects (id, name, path, created_at, last_opened_at) VALUES (?1, ?1, ?1, 'c', 'c')",
            [project],
        )
        .unwrap();
    }
    for (id, project, coordinator, text) in [
        ("default", "p1", true, OLD_COORDINATOR),
        ("edited", "p2", true, &edited),
        ("empty", "p3", true, ""),
        ("personal", "mainframe-no-project", true, OLD_PERSONAL),
        ("specialist", "p1", false, OLD_COORDINATOR),
    ] {
        db.execute(
            "INSERT INTO project_bots (id, project_id, name, coordinator, instructions, created_at)
             VALUES (?1, ?2, ?1, ?3, ?4, 'c')",
            rusqlite::params![id, project, coordinator, text],
        )
        .unwrap();
    }
    run_migrations(&db, LATEST_VERSION).unwrap();
    let text = |id: &str| {
        let read = format!("SELECT instructions FROM project_bots WHERE id = '{id}'");
        strings(&db, &read).remove(0)
    };
    assert_eq!(text("default"), COORDINATOR_INSTRUCTIONS);
    assert_eq!(text("personal"), PERSONAL_ASSISTANT_INSTRUCTIONS);
    assert_eq!(text("edited"), edited);
    assert_eq!(text("empty"), "");
    assert_eq!(text("specialist"), OLD_COORDINATOR);
}

#[test]
fn coordinators_still_called_atlas_become_coordinator() {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db, 114).unwrap();
    seed_project(&db);
    db.execute_batch(
        "INSERT INTO projects (id, name, path, created_at, last_opened_at) VALUES
           ('p2', 'p2', 'p2', 'c', 'c'), ('p3', 'p3', 'p3', 'c', 'c'), ('p4', 'p4', 'p4', 'c', 'c');
         INSERT INTO chats (id, adapter_id, project_id, title, created_at, updated_at) VALUES
           ('follows', 'claude', 'p1', 'Atlas', 'c', 'c'), ('titled', 'claude', 'p2', 'Launch', 'c', 'c'),
           ('specialist', 'claude', 'p1', 'Atlas', 'c', 'c'), ('unrelated', 'claude', 'p1', 'Atlas', 'c', 'c');
         INSERT INTO project_bots (id, project_id, name, coordinator, chat_id, removed_at, created_at) VALUES
           ('default', 'p1', 'Atlas', 1, 'follows', NULL, 'c'),
           ('titled', 'p2', 'Atlas', 1, 'titled', NULL, 'c'),
           ('renamed', 'p3', 'Atlas the Second', 1, NULL, NULL, 'c'),
           ('clash', 'p4', 'Atlas', 1, NULL, NULL, 'c'),
           ('holder', 'p4', 'coordinator', 0, NULL, NULL, 'c'),
           ('gone', 'p1', 'Coordinator', 0, NULL, 'c', 'c'),
           ('specialist', 'p1', 'Atlas', 0, 'specialist', NULL, 'c'),
           ('home', 'mainframe-no-project', 'Atlas', 1, NULL, NULL, 'c');",
    )
    .unwrap();
    run_migrations(&db, LATEST_VERSION).unwrap();
    assert_eq!(
        strings(
            &db,
            "SELECT id || ': ' || name FROM project_bots ORDER BY id"
        ),
        [
            "clash: Atlas",
            "default: Coordinator",
            "gone: Coordinator",
            "holder: coordinator",
            "home: Atlas",
            "renamed: Atlas the Second",
            "specialist: Atlas",
            "titled: Coordinator",
        ]
    );
    assert_eq!(
        strings(&db, "SELECT id || ': ' || title FROM chats ORDER BY id"),
        [
            "follows: Coordinator",
            "specialist: Atlas",
            "titled: Launch",
            "unrelated: Atlas",
        ]
    );
}

#[test]
fn coordinators_keep_atlas_beside_a_bot_without_a_project_called_coordinator() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("mainframe.db");
    {
        let db = Connection::open(&path).unwrap();
        run_migrations(&db, 114).unwrap();
        seed_project(&db);
        db.execute_batch(
            "INSERT INTO personal_bots (id, name, created_at) VALUES ('mine', 'Coordinator', 'c');
             INSERT INTO project_bots (id, project_id, name, coordinator, created_at)
               VALUES ('lead', 'p1', 'Atlas', 1, 'c');",
        )
        .unwrap();
    }
    let db = mainframe_db::DatabaseManager::open(&path).unwrap();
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

#[test]
fn a_bot_of_every_project_becomes_one_bot_and_leaves_every_chat_readable() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("mainframe.db");
    {
        let db = Connection::open(&path).unwrap();
        run_migrations(&db, 115).unwrap();
        seed_project(&db);
        db.execute_batch(
            "INSERT INTO projects (id, name, path, created_at, last_opened_at) VALUES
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
               ('refused', 'w2', 'home', 'Q4', 'declined', 'c');",
        )
        .unwrap();
    }
    let db = mainframe_db::DatabaseManager::open(&path).unwrap();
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
    let [finch] = &db.project_bots.without_project().unwrap()[..] else {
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
