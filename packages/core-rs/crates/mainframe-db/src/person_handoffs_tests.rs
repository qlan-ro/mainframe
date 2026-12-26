use super::*;
use crate::DatabaseManager;
use crate::continuations::{self, Contents, Offer, Staging};
use std::path::Path;

fn open() -> (DatabaseManager, String, String) {
    let db = DatabaseManager::open(Path::new(":memory:")).unwrap();
    let project = db.projects.create("/tmp/handoff-project", None).unwrap().id;
    let new = mainframe_types::chat::NewChat {
        project_id: project.clone(),
        adapter_id: "mock".into(),
        ..Default::default()
    };
    let chat = db.chats.create(&new).unwrap().id;
    (db, project, chat)
}

fn offered(chat: &str, recipient: &str) -> Outgoing {
    Outgoing {
        chat_id: chat.into(),
        project_id: "north".into(),
        owner_id: "ana".into(),
        recipient_id: recipient.into(),
        fingerprint: "f".into(),
        agreed: Some("first".into()),
        prepared: false,
        offer_id: None,
        chat_deleted: false,
    }
}

#[test]
fn an_offer_outlives_its_chat_and_its_project_until_it_is_released() {
    let (db, project, chat) = open();
    let conn = db.connection();
    keep(conn, &offered(&chat, "bo")).unwrap();
    sent(conn, &chat, "one").unwrap();
    let listed = || outgoing(conn).unwrap().pop().unwrap();
    assert!(!listed().chat_deleted);
    db.chats.mark_deleted(&chat).unwrap();
    assert!(listed().chat_deleted);
    db.projects.remove(&project).unwrap();
    assert_eq!(listed().offer_id.as_deref(), Some("one"));
    assert!(listed().chat_deleted);
    assert!(release(conn, &chat, Some("one")).unwrap());
}

#[test]
fn an_open_offer_keeps_its_recipient_until_it_is_released() {
    let (db, _, chat) = open();
    let conn = db.connection();
    assert!(keep(conn, &offered(&chat, "bo")).unwrap());
    assert!(keep(conn, &offered(&chat, "cy")).unwrap(), "never sent");
    assert!(sent(conn, &chat, "one").unwrap());
    assert!(sent(conn, &chat, "one").unwrap(), "a retry");
    assert!(!sent(conn, &chat, "two").unwrap());
    assert!(!keep(conn, &offered(&chat, "bo")).unwrap());
    assert_eq!(of_chat(conn, &chat).unwrap().unwrap().recipient_id, "cy");
    assert!(!release(conn, &chat, Some("two")).unwrap());
    assert!(!release(conn, &chat, None).unwrap());
    assert!(release(conn, &chat, Some("one")).unwrap());
    assert!(outgoing(conn).unwrap().is_empty());
}

#[test]
fn only_the_open_offer_is_prepared_and_releasing_it_frees_the_chat() {
    let (db, _, chat) = open();
    let conn = db.connection();
    let ready = || is_prepared(conn, &chat).unwrap();
    keep(conn, &offered(&chat, "bo")).unwrap();
    assert!(!prepare(conn, &chat, "one", "g", "later").unwrap());
    sent(conn, &chat, "one").unwrap();
    assert!(!prepare(conn, &chat, "two", "g", "later").unwrap());
    assert!(!ready());
    assert!(prepare(conn, &chat, "one", "g", "later").unwrap());
    assert!(ready());
    let row = of_chat(conn, &chat).unwrap().unwrap();
    assert_eq!(
        (row.fingerprint, row.agreed),
        ("g".into(), Some("later".into()))
    );
    release(conn, &chat, Some("one")).unwrap();
    assert!(!ready());
    keep(conn, &offered(&chat, "cy")).unwrap();
    assert!(!ready(), "a new offer starts over");
}

#[test]
fn a_received_copy_is_listed_until_it_becomes_a_chat() {
    let (db, project, chat) = open();
    let conn = db.connection();
    let copy = Staging {
        move_id: "m".into(),
        project_id: project.clone(),
        fingerprint: "f".into(),
        root: "/r".into(),
        worktree_dir: ".w".into(),
        branch: None,
        next_step: None,
        contents: Some(Contents {
            source: None,
            state: None,
            task_key: None,
            left_out: Vec::new(),
            base: "b".into(),
            format: "sha1".into(),
            title: "Fix sign-in".into(),
            adapter_id: "mock".into(),
            rows: Vec::new(),
        }),
        chat_id: None,
        offer: Some(Offer {
            id: "one".into(),
            project_id: "north".into(),
        }),
    };
    continuations::stage(conn, &copy).unwrap();
    completed(conn, &project, "m").unwrap();
    let listed = incoming(conn).unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(
        (
            listed[0].title.as_str(),
            listed[0].adapter_id.as_str(),
            listed[0].completed
        ),
        ("Fix sign-in", "mock", true)
    );
    conn.execute("UPDATE continuations SET chat_id=?1, payload=NULL", [&chat])
        .unwrap();
    assert!(incoming(conn).unwrap().is_empty());
    assert_eq!(
        destination(conn, "one").unwrap(),
        Some((project, "m".into()))
    );
}
