use super::*;
use mainframe_types::project_bots::{COORDINATOR_INSTRUCTIONS, PERSONAL_ASSISTANT_INSTRUCTIONS};

const OLD_COORDINATOR: &str = "You are this project's coordinator. Help the user plan and track the project's work, answer directly when you can, and suggest which specialist to ask when a question needs one.";
const V114_COORDINATOR: &str = "You are this project's coordinator. Answer short questions, and plan and track the work yourself. Don't do longer work here. Anything that takes more than a few minutes becomes a separate session: start it with chat_launch and a full brief, tell the user which session does the work, and end your turn. When its result arrives, check it and report it. Suggest a specialist when a question needs one.";
const V114_PERSONAL: &str = "You are the user's personal assistant. Answer short questions, and help them plan and track their day. Don't do longer work here. Anything that takes more than a few minutes becomes a separate session: start it in the right project with chat_launch and a full brief, tell the user which session does the work, and end your turn. When its result arrives, check it and report it. Ask which project only when that is unclear, and share only what the work needs.";
const V116_RESULTS: &str = "\n\nWhen you have result_show, use it for a result that says more than words: before and after pictures for a UI change, findings for a review or an audit, a chart for numbers over time. Answer in plain text when a sentence is enough. A UI change needs a screenshot before and one after, taken the same way and saved uncommitted in the working folder, not in a temporary folder outside it. Do so when you make the change yourself, and ask for it and for the paths in a brief.";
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
    for project in ["p2", "p3", "p4", "p5"] {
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
        ("last release", "p4", true, V114_COORDINATOR),
        (
            "edited since",
            "p5",
            true,
            &format!("{V114_COORDINATOR} Be brief."),
        ),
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
    assert_eq!(text("last release"), COORDINATOR_INSTRUCTIONS);
    assert_eq!(
        text("edited since"),
        format!("{V114_COORDINATOR} Be brief.")
    );
    assert_eq!(text("edited"), edited);
    assert_eq!(text("empty"), "");
    assert_eq!(text("specialist"), OLD_COORDINATOR);
}

#[test]
fn assistants_from_before_automations_learn_to_offer_them() {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db, 116).unwrap();
    seed_project(&db);
    let coordinator = format!("{V114_COORDINATOR}{V116_RESULTS}");
    let edited = format!("{coordinator} Be brief.");
    let personal = format!("{V114_PERSONAL}{V116_RESULTS}");
    for (id, project, text) in [
        ("default", "p1", &coordinator),
        ("edited", "p1", &edited),
        ("personal", "mainframe-no-project", &personal),
    ] {
        db.execute(
            "INSERT INTO project_bots (id, project_id, name, coordinator, instructions, removed_at, created_at)
             VALUES (?1, ?2, ?1, 1, ?3, CASE ?1 WHEN 'edited' THEN 'c' END, 'c')",
            [id, project, text],
        )
        .unwrap();
    }
    run_migrations(&db, LATEST_VERSION).unwrap();
    let texts = strings(&db, "SELECT instructions FROM project_bots ORDER BY id");
    assert_eq!(
        texts,
        [
            COORDINATOR_INSTRUCTIONS,
            &edited,
            PERSONAL_ASSISTANT_INSTRUCTIONS
        ]
    );
}

fn upgraded_from_114() -> Connection {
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
    db.execute(
        "UPDATE project_bots SET instructions = iif(id = 'home', ?2, ?1)",
        [V114_COORDINATOR, V114_PERSONAL],
    )
    .unwrap();
    run_migrations(&db, LATEST_VERSION).unwrap();
    db
}

#[test]
fn coordinators_still_called_atlas_become_coordinator() {
    let db = upgraded_from_114();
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
fn renamed_coordinators_get_the_new_text_and_the_fresh_schema() {
    let db = upgraded_from_114();
    let fresh = Connection::open_in_memory().unwrap();
    initialize_schema(&fresh).unwrap();
    assert_eq!(schema_sql(&db), schema_sql(&fresh));
    let with_text = |text: &str| {
        let read = format!(
            "SELECT id FROM project_bots WHERE instructions = '{}' ORDER BY id",
            text.replace('\'', "''")
        );
        strings(&db, &read)
    };
    assert_eq!(
        with_text(COORDINATOR_INSTRUCTIONS),
        ["clash", "default", "renamed", "titled"]
    );
    assert_eq!(with_text(PERSONAL_ASSISTANT_INSTRUCTIONS), ["home"]);
}

#[test]
fn coordinators_keep_atlas_beside_a_specialist_of_every_project_called_coordinator() {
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
        assert_eq!(
            names,
            [("Atlas", true), ("Coordinator", false)],
            "{project}"
        );
    }
}
