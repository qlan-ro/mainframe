//! Credential metadata and grants: the upgrade of an existing database, label sync, and who a
//! stored chat counts as.

use mainframe_db::credential_grants::{self as grants, ChatIdentity, NewGrant};
use mainframe_db::credentials::{self, NewCredential};
use mainframe_db::migrations::{LATEST_VERSION, run_migrations};
use mainframe_db::{BotCreate, ConsultQuestion, DatabaseManager};
use mainframe_types::credential::{
    CredentialAccess, CredentialPurpose, GrantDuration, Grantee, GranteeKind,
};
use mainframe_types::project_bots::NewProjectBot;
use rusqlite::Connection;

use crate::support::{chat_on, memory_db};

fn agent_credential(db: &Connection, id: &str) {
    let new = NewCredential {
        id: id.into(),
        name: format!("{id} key"),
        purpose: CredentialPurpose::Agent,
        hosts: vec!["api.example.com".into()],
        access: CredentialAccess::ReadWrite,
        label: format!("credential:{id}"),
    };
    credentials::insert(db, &new).unwrap();
}

fn grant(db: &Connection, kind: GranteeKind, id: &str, chat: Option<&str>) -> String {
    let duration = if chat.is_some() {
        GrantDuration::Chat
    } else {
        GrantDuration::Always
    };
    let new = NewGrant {
        credential_id: "c1",
        grantee: &Grantee {
            kind,
            id: id.into(),
        },
        access: CredentialAccess::Read,
        duration,
        chat_id: chat,
    };
    grants::insert(db, &new).unwrap().id
}

fn specialist(db: &DatabaseManager, project: &str) -> String {
    let bot = NewProjectBot {
        name: "Finch".into(),
        adapter_id: "claude".into(),
        ..Default::default()
    };
    match db.project_bots.create(project, &bot).unwrap() {
        BotCreate::Created(bot) => bot.id,
        BotCreate::NameTaken(holder) => panic!("{holder:?}"),
    }
}

fn identity(db: &DatabaseManager, chat: &str) -> ChatIdentity {
    grants::chat_identity(db.connection(), chat)
        .unwrap()
        .unwrap()
}

#[test]
fn a_v74_database_gains_empty_credential_tables_and_keeps_its_rows() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("mainframe.db");
    {
        let db = Connection::open(&path).unwrap();
        run_migrations(&db, 74).unwrap();
        db.execute_batch(
            "INSERT INTO projects (id, name, path, created_at, last_opened_at)
                 VALUES ('p1', 'proj', '/tmp/p1', 'now', 'now');
             INSERT INTO project_bots (id, project_id, name, created_at)
                 VALUES ('b1', 'p1', 'Finch', 'now');",
        )
        .unwrap();
    }

    let db = DatabaseManager::open(&path).unwrap();
    let conn = db.connection();
    let version: i64 = conn
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .unwrap();
    assert_eq!(version, LATEST_VERSION);
    assert!(credentials::list(conn).unwrap().is_empty());
    assert_eq!(credentials::signing_key(conn).unwrap(), None);
    let bot = db.project_bots.get("p1", "b1").unwrap().unwrap();
    assert_eq!(bot.name, "Finch");

    agent_credential(conn, "c1");
    grant(conn, GranteeKind::Bot, "b1", None);
    assert_eq!(grants::list(conn, "c1").unwrap().len(), 1);
}

#[test]
fn automation_labels_join_once_and_leave_with_their_value() {
    let (db, _project) = memory_db();
    let conn = db.connection();
    agent_credential(conn, "c1");
    let labels = |names: &[&str]| names.iter().map(|n| (*n).to_string()).collect::<Vec<_>>();
    credentials::sync_automation_labels(conn, &labels(&["GitHub", "github", "ado"])).unwrap();
    let before = credentials::list(conn).unwrap();
    credentials::sync_automation_labels(conn, &labels(&["github", "ado"])).unwrap();

    let after = credentials::list(conn).unwrap();
    let names: Vec<_> = after.iter().map(|c| (c.name.as_str(), c.purpose)).collect();
    use CredentialPurpose::{Agent, Automation};
    assert_eq!(
        names,
        [
            ("c1 key", Agent),
            ("github", Automation),
            ("ado", Automation)
        ]
    );
    let id = |rows: &[credentials::CredentialRecord]| {
        rows.iter().find(|c| c.name == "github").unwrap().id.clone()
    };
    assert_eq!(id(&before), id(&after), "a known label keeps its row");
    assert_eq!(
        credentials::find_for_agent(conn, "github").unwrap(),
        None,
        "an automation credential is not there for agents"
    );
}

#[test]
fn a_chat_is_its_bots_only_while_the_bot_exists_and_nobody_delegated_it() {
    let (db, project) = memory_db();
    let conn = db.connection();
    let bot = specialist(&db, &project);
    let coordinator = db.project_bots.directory(&project).unwrap().bots[0]
        .id
        .clone();
    let [home, direct, consult, child, plain] =
        std::array::from_fn(|_| chat_on(&db, &project, "claude").id);
    db.project_bots
        .bind_conversation(&coordinator, &home)
        .unwrap();
    db.project_bots.bind_conversation(&bot, &direct).unwrap();
    let asked = ConsultQuestion {
        home: &home,
        message_id: None,
        question: "Check it",
        draft: None,
    };
    for (request, chat) in [("r1", &consult), ("r2", &child)] {
        db.project_bots
            .reserve_consult(&bot, request, &asked)
            .unwrap();
        db.project_bots.bind_consult(&bot, request, chat).unwrap();
    }
    conn.execute(
        "INSERT INTO delegated_tasks (id, parent_chat_id, child_chat_id, status, depth, created_at,
         updated_at) VALUES ('t1', ?1, ?2, 'running', 1, 'now', 'now')",
        [&direct, &child],
    )
    .unwrap();

    for (chat, expected) in [
        (&home, Some(&coordinator)),
        (&direct, Some(&bot)),
        (&consult, Some(&bot)),
        (&child, None),
        (&plain, None),
    ] {
        assert_eq!(identity(&db, chat).bot_id.as_ref(), expected);
    }

    agent_credential(conn, "c1");
    grant(conn, GranteeKind::Bot, &bot, None);
    let usable = |chat: &str| {
        let chat = identity(&db, chat);
        grants::usable_by(conn, "c1", &chat).unwrap().len()
    };
    let counts = [&home, &direct, &consult, &child, &plain].map(|chat| usable(chat));
    assert_eq!(counts, [0, 1, 1, 0, 0]);

    conn.execute(
        "UPDATE project_bots SET removed_at = 'now' WHERE id = ?",
        [&bot],
    )
    .unwrap();
    assert_eq!(
        usable(&direct),
        0,
        "a removed bot keeps its row, not its access"
    );
    db.chats.mark_deleted(&plain).unwrap();
    assert_eq!(grants::chat_identity(conn, &plain).unwrap(), None);
}

#[test]
fn a_chat_grant_reaches_one_chat_and_is_replaced_not_repeated() {
    let (db, project) = memory_db();
    let conn = db.connection();
    let first = chat_on(&db, &project, "claude").id;
    let second = chat_on(&db, &project, "claude").id;
    agent_credential(conn, "c1");
    grant(conn, GranteeKind::Project, &project, Some(&first));
    let kept = grant(conn, GranteeKind::Project, &project, Some(&first));

    let ids: Vec<_> = grants::list(conn, "c1")
        .unwrap()
        .into_iter()
        .map(|grant| grant.id)
        .collect();
    assert_eq!(ids, [kept]);
    let usable = |chat: &str| {
        let chat = identity(&db, chat);
        grants::usable_by(conn, "c1", &chat).unwrap().len()
    };
    assert_eq!((usable(&first), usable(&second)), (1, 0));

    credentials::delete(conn, "c1").unwrap();
    assert!(grants::list(conn, "c1").unwrap().is_empty());
}

#[test]
fn the_first_signing_key_is_registered_once() {
    let (db, _project) = memory_db();
    let conn = db.connection();
    assert!(credentials::register_signing_key(conn, "one").unwrap());
    assert!(!credentials::register_signing_key(conn, "two").unwrap());
    assert_eq!(credentials::signing_key(conn).unwrap().unwrap().0, "one");
}
