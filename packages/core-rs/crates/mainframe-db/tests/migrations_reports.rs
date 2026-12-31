use super::*;
use mainframe_types::project_bots::{COORDINATOR_INSTRUCTIONS, PERSONAL_ASSISTANT_INSTRUCTIONS};

const OLD_COORDINATOR: &str = "You are this project's coordinator. Help the user plan and track the project's work, answer directly when you can, and suggest which specialist to ask when a question needs one.";
const V114_COORDINATOR: &str = "You are this project's coordinator. Answer short questions, and plan and track the work yourself. Don't do longer work here. Anything that takes more than a few minutes becomes a separate session: start it with chat_launch and a full brief, tell the user which session does the work, and end your turn. When its result arrives, check it and report it. Suggest a specialist when a question needs one.";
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
