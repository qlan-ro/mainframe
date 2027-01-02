use mainframe_types::project_bots::NewProjectBot;
use tempfile::TempDir;

use crate::{BotCreate, ConsultQuestion, ConsultReservation, DatabaseManager, InstructionsSave};

fn open() -> (TempDir, DatabaseManager, String) {
    let dir = tempfile::tempdir().unwrap();
    let db = DatabaseManager::open(&dir.path().join("mainframe.db")).unwrap();
    let project = db.projects.create("/tmp/bots-project", None).unwrap();
    (dir, db, project.id)
}

fn add_chat(db: &DatabaseManager, project_id: &str, id: &str) {
    db.connection()
        .execute(
            "INSERT INTO chats (id, adapter_id, project_id, status, created_at, updated_at) \
             VALUES (?, 'claude', ?, 'active', 'now', 'now')",
            [id, project_id],
        )
        .unwrap();
}

fn finch(db: &DatabaseManager, project_id: &str) -> String {
    let bot = NewProjectBot {
        name: "Finch".into(),
        instructions: "Review designs.".into(),
        adapter_id: "claude".into(),
        skills: vec!["design-review".into()],
        ..Default::default()
    };
    let BotCreate::Created(bot) = db.project_bots.create(project_id, &bot).unwrap() else {
        panic!("Finch's name is free")
    };
    bot.id
}

fn asked(question: &str) -> ConsultQuestion<'_> {
    ConsultQuestion {
        home: "home",
        message_id: Some("m1"),
        question,
        draft: None,
    }
}

fn chat_count(db: &DatabaseManager) -> i64 {
    let sql = "SELECT COUNT(*) FROM chats";
    db.connection().query_row(sql, [], |r| r.get(0)).unwrap()
}

#[test]
fn a_directory_read_adds_one_coordinator_and_no_chat() {
    let (_dir, db, project) = open();
    let first = db.project_bots.directory(&project).unwrap();
    // A trigger sees an attempt that `OR IGNORE` would hide.
    db.connection()
        .execute_batch(
            "CREATE TEMP TRIGGER no_insert BEFORE INSERT ON project_bots \
             BEGIN SELECT RAISE(FAIL, 'a read wrote'); END",
        )
        .unwrap();
    let again = db.project_bots.directory(&project).unwrap();
    assert_eq!(first, again);
    assert_eq!(first.revision, 0);
    let [lead] = &first.bots[..] else {
        panic!("{first:?}")
    };
    assert_eq!((&*lead.name, lead.coordinator), ("Coordinator", true));
    assert_eq!((lead.chat_id.as_deref(), lead.shared), (None, false));
    assert_eq!(chat_count(&db), 0);
}

#[test]
fn instructions_save_only_against_the_current_revision() {
    let (_dir, db, project) = open();
    let bots = &db.project_bots;
    let InstructionsSave::Saved(saved) = bots.save_instructions(&project, 0, "P1", "M1").unwrap()
    else {
        panic!("first save is current")
    };
    assert_eq!(
        (saved.revision, saved.project_instructions.as_str()),
        (1, "P1")
    );
    assert!(matches!(
        bots.save_instructions(&project, 0, "P2", "M2").unwrap(),
        InstructionsSave::Stale
    ));
    assert_eq!(bots.directory(&project).unwrap().my_instructions, "M1");
}

#[test]
fn personal_instructions_reach_only_the_coordinator_conversation() {
    let (_dir, db, project) = open();
    let bots = &db.project_bots;
    let lead = bots.directory(&project).unwrap().bots[0].id.clone();
    let finch = finch(&db, &project);
    bots.save_instructions(&project, 0, "Project rule", "Be brief")
        .unwrap();
    for chat in ["home", "direct", "consult", "other"] {
        add_chat(&db, &project, chat);
    }
    bots.bind_conversation(&lead, "home").unwrap();
    bots.bind_conversation(&finch, "direct").unwrap();
    bots.reserve_consult(&finch, "r1", &asked("Q?")).unwrap();
    bots.bind_consult(&finch, "r1", "consult").unwrap();

    let home = bots.turn_instructions("home").unwrap().unwrap();
    assert_eq!(home.personal.as_deref(), Some("Be brief"));
    assert_eq!(
        (home.project.as_str(), home.consult),
        ("Project rule", false)
    );
    assert!(home.skills.is_empty());
    for (chat, consult) in [("direct", false), ("consult", true)] {
        let turn = bots.turn_instructions(chat).unwrap().unwrap();
        assert_eq!(
            (turn.bot_name.as_str(), turn.bot.as_str(), turn.personal),
            ("Finch", "Review designs.", None),
            "{chat}"
        );
        assert_eq!(turn.consult, consult, "{chat}");
        assert_eq!(turn.skills, ["design-review"], "{chat}");
    }
    assert_eq!(bots.turn_instructions("other").unwrap(), None);
}

#[test]
fn a_turn_knows_when_its_project_copies_a_shared_one() {
    let (_dir, db, project) = open();
    let finch = finch(&db, &project);
    add_chat(&db, &project, "direct");
    let bots = &db.project_bots;
    bots.bind_conversation(&finch, "direct").unwrap();
    assert!(!bots.turn_instructions("direct").unwrap().unwrap().linked);
    db.projects.set_cloud_project(&project, "team-1").unwrap();
    assert!(bots.turn_instructions("direct").unwrap().unwrap().linked);
}

#[test]
fn a_conversation_binds_once_and_lets_go_of_a_closed_chat() {
    let (_dir, db, project) = open();
    let bots = &db.project_bots;
    let finch = finch(&db, &project);
    for chat in ["c1", "c2", "c3"] {
        add_chat(&db, &project, chat);
    }
    assert_eq!(bots.bind_conversation(&finch, "c1").unwrap(), "c1");
    assert_eq!(bots.bind_conversation(&finch, "c2").unwrap(), "c1");
    assert_eq!(
        bots.live_conversation(&finch).unwrap().as_deref(),
        Some("c1")
    );

    for (closing, next) in [
        ("UPDATE chats SET status = 'archived' WHERE id = 'c1'", "c2"),
        ("UPDATE chats SET deleted_at = 'now' WHERE id = 'c2'", "c3"),
    ] {
        db.connection().execute(closing, []).unwrap();
        assert_eq!(bots.live_conversation(&finch).unwrap(), None, "{closing}");
        assert_eq!(bots.bind_conversation(&finch, next).unwrap(), next);
    }
}

#[test]
fn a_consult_request_id_keeps_its_question_and_chat() {
    let (_dir, db, project) = open();
    let bots = &db.project_bots;
    let finch = finch(&db, &project);
    add_chat(&db, &project, "c1");
    let reserved = |chat_id: Option<&str>| ConsultReservation::Reserved {
        chat_id: chat_id.map(Into::into),
    };
    assert_eq!(
        bots.reserve_consult(&finch, "r1", &asked("Q?")).unwrap(),
        reserved(None)
    );
    bots.bind_consult(&finch, "r1", "c1").unwrap();
    assert_eq!(
        bots.reserve_consult(&finch, "r1", &asked("Q?")).unwrap(),
        reserved(Some("c1"))
    );
    assert_eq!(
        bots.reserve_consult(&finch, "r1", &asked("Other?"))
            .unwrap(),
        ConsultReservation::Conflict
    );
    let elsewhere = ConsultQuestion {
        message_id: Some("m2"),
        ..asked("Q?")
    };
    assert_eq!(
        bots.reserve_consult(&finch, "r1", &elsewhere).unwrap(),
        ConsultReservation::Conflict
    );
    db.connection()
        .execute("UPDATE chats SET status = 'archived' WHERE id = 'c1'", [])
        .unwrap();
    assert_eq!(
        bots.reserve_consult(&finch, "r1", &asked("Q?")).unwrap(),
        ConsultReservation::Closed
    );
}

#[test]
fn a_removed_coordinator_keeps_its_row_and_makes_room_for_one_more() {
    let (_dir, db, project) = open();
    let bots = &db.project_bots;
    let lead = bots.directory(&project).unwrap().bots.remove(0);
    assert_eq!((lead.memory.as_str(), lead.removed_at), ("", None));
    let insert = "INSERT INTO project_bots (id, project_id, name, coordinator, created_at)
         VALUES (?1, ?2, 'Nova', 1, 'now')";
    let db = db.connection();
    assert!(db.execute(insert, ["n1", project.as_str()]).is_err());

    let remove =
        "UPDATE project_bots SET removed_at = 'later', memory = 'Prefers navy' WHERE id = ?";
    db.execute(remove, [&lead.id]).unwrap();
    db.execute(insert, ["n1", project.as_str()]).unwrap();
    assert!(db.execute(insert, ["n2", project.as_str()]).is_err());
    let old = bots.get(&project, &lead.id).unwrap().unwrap();
    assert_eq!(old.removed_at.as_deref(), Some("later"));
    assert_eq!(old.memory, "Prefers navy");
}

#[test]
fn removing_the_project_removes_its_bots_and_settings() {
    let (_dir, db, project) = open();
    let finch = finch(&db, &project);
    add_chat(&db, &project, "c1");
    db.project_bots.bind_conversation(&finch, "c1").unwrap();
    db.project_bots
        .save_instructions(&project, 0, "P", "M")
        .unwrap();
    db.projects.remove(&project).unwrap();
    for table in [
        "project_bots",
        "project_bot_settings",
        "project_bot_consults",
        "project_bot_past_chats",
    ] {
        let count: i64 = db
            .connection()
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0, "{table}");
    }
}

#[test]
fn upgrade_never_guesses_a_home_and_reopening_preserves_the_original_credit() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("mainframe.db");
    let old = rusqlite::Connection::open(&path).unwrap();
    crate::migrations::run_migrations(&old, 56).unwrap();
    old.execute_batch(
        "INSERT INTO projects (id, name, path, created_at, last_opened_at)
             VALUES ('p', 'Test', '/tmp/bots-upgrade', 'now', 'now');
         INSERT INTO project_bots (id, project_id, name, created_at)
             VALUES ('b', 'p', 'Finch', 'now');
         INSERT INTO chats (id, adapter_id, project_id, status, created_at, updated_at)
             VALUES ('old', 'claude', 'p', 'active', 'now', 'now');
         INSERT INTO project_bot_consults (bot_id, request_id, question, chat_id, created_at)
             VALUES ('b', 'legacy', 'Question', 'old', 'now');",
    )
    .unwrap();
    drop(old);
    let db = DatabaseManager::open(&path).unwrap();
    let bots = &db.project_bots;
    let origin = bots.consult_origin().unwrap();
    let lead = bots.directory("p").unwrap().bots[0].id.clone();
    add_chat(&db, "p", "home");
    add_chat(&db, "p", "new");
    bots.bind_conversation(&lead, "home").unwrap();
    assert_eq!(
        bots.reserve_consult("b", "legacy", &asked("Question"))
            .unwrap(),
        ConsultReservation::Conflict
    );
    bots.reserve_consult("b", "r", &asked("Check")).unwrap();
    bots.bind_consult("b", "r", "new").unwrap();
    assert!(bots.consults("p", "home").unwrap().is_empty());
    bots.accept_consult("new").unwrap();
    db.connection()
        .execute("UPDATE project_bots SET name='Renamed' WHERE id='b'", [])
        .unwrap();
    drop(db);
    let reopened = DatabaseManager::open(&path).unwrap();
    let bots = &reopened.project_bots;
    assert_eq!(bots.consult_origin().unwrap(), origin);
    assert!(
        matches!(bots.reserve_consult("b", "r", &asked("Check")).unwrap(), ConsultReservation::Accepted { chat_id } if chat_id == "new")
    );
    let rows = bots.consults("p", "home").unwrap();
    assert_eq!(
        serde_json::to_value(rows).unwrap(),
        serde_json::json!([{"name":"Finch", "face":"pip", "botId":"b", "chatId":"new", "question":"Check", "messageId":"m1", "requestId":"r"}])
    );
}
