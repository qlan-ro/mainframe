use super::*;
use crate::DatabaseManager;
use mainframe_types::chat::ChatMessageType;
use mainframe_types::orchestration::QueuedTaskResult;
use mainframe_types::skill::SkillInvocation;
fn input(uuid: &str) -> QueuedInput {
    QueuedInput {
        delivery: DeliveryState::Pending,
        uuid: uuid.into(),
        content: "text".into(),
        prepared_text: "attachment\n\ntext".into(),
        text_prefix: "attachment".into(),
        images: vec![QueuedImage {
            media_type: "image/png".into(),
            data: "aW1hZ2U=".into(),
            path: Some("/tmp/image.png".into()),
        }],
        attachment_ids: Some(vec!["attachment-id".into()]),
        command: Some(QueuedCommand {
            name: "explain".into(),
            source: "mainframe".into(),
            args: Some("args".into()),
        }),
        skill: Some(SkillInvocation {
            name: "review".into(),
            path: "/repo/review/SKILL.md".into(),
        }),
        message: ChatMessage {
            id: uuid.into(),
            chat_id: "c".into(),
            r#type: ChatMessageType::User,
            content: Vec::new(),
            timestamp: "timestamp".into(),
            metadata: None,
        },
        attempt: None,
        task_results: Vec::new(),
        parked: false,
    }
}
pub(super) fn task_result(uuid: &str, task_id: &str) -> QueuedInput {
    let mut row = input(uuid);
    row.skill = None;
    row.task_results = vec![QueuedTaskResult {
        task_id: task_id.into(),
        child_chat_id: format!("{task_id}-child"),
    }];
    row
}

pub(super) fn delivery(db: &DatabaseManager, task_id: &str) -> String {
    db.connection()
        .query_row(
            "SELECT delivery FROM delegated_tasks WHERE id=?1",
            [task_id],
            |row| row.get(0),
        )
        .unwrap()
}

#[test]
fn task_result_queue_write_rolls_back_when_delivery_update_fails() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("db");
    let db = DatabaseManager::open(&path).unwrap();
    db.connection().execute_batch("
        INSERT INTO projects(id,name,path,created_at,last_opened_at) VALUES ('p','p','/p','','');
        INSERT INTO chats(id,project_id,adapter_id,status,created_at,updated_at)
            VALUES ('c','p','claude','active','','');
        INSERT INTO delegated_tasks(id,parent_chat_id,child_chat_id,status,depth,delivery,created_at,updated_at)
            VALUES ('task','c','task-child','completed',1,'owed','','');
        CREATE TEMP TRIGGER interrupted_delivery BEFORE UPDATE OF delivery ON delegated_tasks
            BEGIN SELECT RAISE(ABORT, 'interrupted delivery'); END;
    ").unwrap();
    let row = task_result("result", "task");
    let failed = put_task_result(db.connection(), "c", &row);
    drop(db);
    let db = DatabaseManager::open(&path).unwrap();
    assert!(list(db.connection(), "c").unwrap().is_empty());
    assert!(failed.is_err());
    assert!(put_task_result(db.connection(), "c", &row).unwrap());
    remove(db.connection(), "c", &row.uuid).unwrap();
    assert!(!put_task_result(db.connection(), "c", &row).unwrap());
    assert!(list(db.connection(), "c").unwrap().is_empty());
}

#[test]
fn queued_task_settles_only_when_its_row_leaves_the_queue() {
    let db = DatabaseManager::open(std::path::Path::new(":memory:")).unwrap();
    db.connection().execute_batch("
        INSERT INTO projects(id,name,path,created_at,last_opened_at) VALUES ('p','p','/p','','');
        INSERT INTO chats(id,project_id,adapter_id,status,created_at,updated_at)
            VALUES ('c','p','claude','active','','');
        INSERT INTO delegated_tasks(id,parent_chat_id,child_chat_id,status,depth,delivery,created_at,updated_at)
            VALUES ('taken','c','taken-child','completed',1,'owed','',''), ('discarded','c','discarded-child','completed',1,'owed','','');
    ").unwrap();
    for (task, leave, settled) in [
        (
            "taken",
            remove as fn(&Connection, &str, &str) -> Result<bool, DbError>,
            "delivered",
        ),
        ("discarded", discard, "dropped"),
    ] {
        let row = task_result(task, task);
        assert!(
            put_task_result(db.connection(), "c", &row).unwrap(),
            "{task}"
        );
        assert_eq!(delivery(&db, task), "queued", "{task}");
        assert_eq!(
            list(db.connection(), "c").unwrap()[0].task_results,
            row.task_results,
            "{task}"
        );
        assert!(leave(db.connection(), "c", task).unwrap(), "{task}");
        assert_eq!(delivery(&db, task), settled, "{task}");
        assert!(!leave(db.connection(), "c", task).unwrap(), "{task}");
    }
}

#[test]
fn durable_fifo_keeps_payload_and_updates_without_reordering() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("db");
    let db = DatabaseManager::open(&path).unwrap();
    db.connection().execute("INSERT INTO projects(id,name,path,created_at,last_opened_at) VALUES ('p','p','/p','','')",[]).unwrap();
    db.connection().execute("INSERT INTO chats(id,project_id,adapter_id,status,created_at,updated_at) VALUES ('c','p','claude','active','','')",[]).unwrap();
    set_pause(db.connection(), "c", Some("Stopped")).unwrap();
    put(db.connection(), "c", &input("one")).unwrap();
    put(db.connection(), "c", &input("two")).unwrap();
    let mut unresolved = input("one");
    unresolved.set_delivery(DeliveryState::Unconfirmed);
    put(db.connection(), "c", &unresolved).unwrap();
    drop(db);
    let db = DatabaseManager::open(&path).unwrap();
    assert_eq!(
        list(db.connection(), "c").unwrap()[0].delivery,
        DeliveryState::Unconfirmed
    );
    let mut first = list(db.connection(), "c").unwrap().remove(0);
    first.content = "edited".into();
    first.set_delivery(DeliveryState::Rejected);
    put(db.connection(), "c", &first).unwrap();
    drop(db);
    let db = DatabaseManager::open(&path).unwrap();
    assert_eq!(
        list(db.connection(), "c").unwrap()[0].delivery,
        DeliveryState::Rejected
    );
    let items = list(db.connection(), "c").unwrap();
    assert_eq!(
        items.iter().map(|i| i.uuid.as_str()).collect::<Vec<_>>(),
        vec!["one", "two"]
    );
    assert_eq!(items[0].images[0].data, "aW1hZ2U=");
    assert_eq!(items[0].attachment_ids, Some(vec!["attachment-id".into()]));
    assert_eq!(
        items[0].command.as_ref().unwrap().args.as_deref(),
        Some("args")
    );
    assert_eq!(items[0].skill, input("one").skill);
    let paused = |admits_results| {
        Some(QueuePause {
            reason: "Stopped".into(),
            admits_results,
        })
    };
    assert_eq!(pause(db.connection(), "c").unwrap(), paused(false));
    admit_results(db.connection(), "c").unwrap();
    assert_eq!(pause(db.connection(), "c").unwrap(), paused(true));
    set_pause(db.connection(), "c", Some("Stopped")).unwrap();
    assert_eq!(pause(db.connection(), "c").unwrap(), paused(false));
    set_pause(db.connection(), "c", None).unwrap();
    admit_results(db.connection(), "c").unwrap();
    assert_eq!(pause(db.connection(), "c").unwrap(), None);
    assert!(remove(db.connection(), "c", "one").unwrap());
    assert!(!remove(db.connection(), "c", "one").unwrap());
    assert_eq!(list(db.connection(), "c").unwrap()[0].uuid, "two");
}

#[test]
fn an_attempt_update_applies_only_while_the_row_carries_that_attempt() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("db");
    let db = DatabaseManager::open(&path).unwrap();
    db.connection().execute("INSERT INTO projects(id,name,path,created_at,last_opened_at) VALUES ('p','p','/p','','')",[]).unwrap();
    db.connection().execute("INSERT INTO chats(id,project_id,adapter_id,status,created_at,updated_at) VALUES ('c','p','claude','active','','')",[]).unwrap();
    let mut sent = input("one");
    sent.attempt = Some("a1".into());
    sent.set_delivery(DeliveryState::Unconfirmed);
    put(db.connection(), "c", &sent).unwrap();
    let mut back = sent.clone();
    back.set_delivery(DeliveryState::Pending);
    back.attempt = Some("a0".into());
    assert!(!put_back(db.connection(), "c", &back).unwrap());
    back.attempt = Some("a1".into());
    assert!(put_back(db.connection(), "c", &back).unwrap());
    // Pending now: the same attempt no longer matches.
    assert!(!put_back(db.connection(), "c", &back).unwrap());
    assert_eq!(
        list(db.connection(), "c").unwrap()[0].delivery,
        DeliveryState::Pending
    );
    let mut parked = sent;
    parked.parked = true;
    assert!(replace(db.connection(), "c", "one", &parked).unwrap());
    drop(db);
    let db = DatabaseManager::open(&path).unwrap();
    assert!(!put_back(db.connection(), "c", &back).unwrap(), "revived");
    assert_eq!(list(db.connection(), "c").unwrap(), vec![parked]);
}

#[test]
fn an_edit_keeps_the_skill_only_while_the_text_still_names_it() {
    for (edited, kept) in [
        ("/review", true),
        ("/review other files", true),
        ("/reviewer", false),
        ("review it", false),
        ("", false),
    ] {
        let mut row = input("one");
        row.edit_content(edited);
        assert_eq!(row.skill.is_some(), kept, "{edited:?}");
    }
}
