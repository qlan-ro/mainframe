use super::*;

/// Two projects that already share a worker with the personal assistant and bots without a project.
const BOTS: &str = "INSERT INTO projects (id, name, path, created_at, last_opened_at) VALUES
      ('p2', 'Two', '/tmp/two', 'c', 'c');
    INSERT INTO project_bots (id, project_id, name, coordinator, created_at, removed_at) VALUES
      ('p2-lead', 'p2', 'Coordinator', 1, '2', NULL),
      ('p1-lead', 'p1', 'Coordinator', 1, '1', NULL),
      ('p1-old-lead', 'p1', 'Atlas', 1, '0', 'gone'),
      ('assistant', 'mainframe-no-project', 'Personal assistant', 1, '0', NULL),
      ('p1-late', 'p1', 'Ash', 0, '9', NULL),
      ('p1-early', 'p1', 'Birch', 0, '3', NULL),
      ('p1-gone', 'p1', 'Cedar', 0, '2', 'gone'),
      ('p2-a', 'p2', 'Ash', 0, '3', NULL),
      ('p2-b', 'p2', 'Birch', 0, '4', NULL),
      ('free', 'mainframe-no-project', 'Wren', 0, '5', NULL);";

#[test]
fn existing_bots_get_the_faces_they_would_have_been_made_with() {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db, 118).unwrap();
    seed_project(&db);
    db.execute_batch(BOTS).unwrap();
    run_migrations(&db, 119).unwrap();
    let faces = "SELECT id || ' ' || face FROM project_bots ORDER BY id";
    assert_eq!(
        strings(&db, faces),
        [
            "assistant sunny",
            "free pip",
            "p1-early nova",
            "p1-gone dash",
            "p1-late milo",
            "p1-lead pip",
            "p1-old-lead milo",
            "p2-a pip",
            "p2-b milo",
            "p2-lead nova",
        ]
    );
}
