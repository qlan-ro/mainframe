//! Which sessions the weekly archive looks at, and which pull requests keep one.
#![allow(clippy::unwrap_used, reason = "Test assertions and scenarios")]

use mainframe_db::DatabaseManager;
use mainframe_db::started_sessions::{created_prs, untouched_since};
use mainframe_types::adapter::{DetectedPr, DetectedPrSource};
use mainframe_types::chat::ChatStatus;
use mainframe_types::chat_patch::ChatPatch;

use crate::support::{memory_db, new_chat};

const CUTOFF: &str = "2026-01-08T12:00:00.000Z";

/// A session `bot` started, last used exactly at the cutoff.
fn started(db: &DatabaseManager, project: &str, parent: Option<&str>) -> String {
    let chat = db.chats.create(&new_chat(project)).unwrap().id;
    db.chats.set_agent_lineage(&chat, "bot", parent).unwrap();
    set(db, &chat, &format!("updated_at = '{CUTOFF}'"));
    chat
}

fn set(db: &DatabaseManager, chat: &str, change: &str) {
    let sql = format!("UPDATE chats SET {change} WHERE id = ?1");
    assert_eq!(db.connection().execute(&sql, [chat]).unwrap(), 1);
}

#[test]
fn only_an_unpinned_session_an_agent_started_a_week_ago_is_looked_at() {
    let later = "'2026-01-08T12:00:00.001Z'";
    let cases = [
        ("exactly a week", "title = 'x'".to_owned(), true),
        ("used since", format!("updated_at = {later}"), false),
        (
            "written in since",
            format!("last_written_at = {later}"),
            false,
        ),
        ("restored since", format!("restored_at = {later}"), false),
        ("ended", "status = 'ended'".to_owned(), true),
        ("pinned", "pinned = 1".to_owned(), false),
        (
            "the user's own",
            "created_by_chat_id = NULL".to_owned(),
            false,
        ),
        ("a task", "parent_chat_id = 'bot'".to_owned(), false),
        (
            "an automation run",
            "automation_run_id = 'run'".to_owned(),
            false,
        ),
        ("a side chat", "temporary = 1".to_owned(), false),
        ("archived", "status = 'archived'".to_owned(), false),
        ("deleted", "deleted_at = 'x'".to_owned(), false),
    ];
    for (name, change, found) in cases {
        let (db, project) = memory_db();
        let chat = started(&db, &project, None);
        set(&db, &chat, &change);
        let ids = untouched_since(db.connection(), CUTOFF).unwrap();
        assert_eq!(ids == [chat], found, "{name}");
    }
}

#[test]
fn a_restored_session_counts_as_used_again() {
    let (db, project) = memory_db();
    let chat = started(&db, &project, None);
    for status in [ChatStatus::Archived, ChatStatus::Active] {
        let patch = ChatPatch {
            status: Some(status),
            ..Default::default()
        };
        db.chats.update(&chat, &patch).unwrap();
    }
    set(&db, &chat, &format!("updated_at = '{CUTOFF}'"));
    let ids = || untouched_since(db.connection(), CUTOFF).unwrap();
    assert!(ids().is_empty());
    set(&db, &chat, "restored_at = NULL");
    assert_eq!(ids(), std::slice::from_ref(&chat));
}

#[test]
fn a_session_answers_for_the_pull_requests_its_tasks_created_but_not_for_mentioned_ones() {
    let (db, project) = memory_db();
    let session = started(&db, &project, None);
    let in_task = |parent: &str| {
        let task = db.chats.create(&new_chat(&project)).unwrap().id;
        let lineage = db.chats.set_agent_lineage(&task, parent, Some(parent));
        lineage.unwrap();
        task
    };
    let task = in_task(&session);
    let nested = in_task(&task);
    let other = started(&db, &project, None);
    let pr = |number, source| DetectedPr {
        url: format!("https://github.com/o/r/pull/{number}"),
        owner: "o".into(),
        repo: "r".into(),
        number,
        source,
    };
    use DetectedPrSource::{Created, Mentioned};
    for (chat, prs) in [
        (&session, vec![pr(1, Created), pr(2, Mentioned)]),
        (&task, vec![pr(1, Created)]),
        (&nested, vec![pr(3, Created)]),
        (&other, vec![pr(4, Created)]),
    ] {
        db.chats.add_detected_prs(chat, &prs).unwrap();
    }
    let found = created_prs(db.connection(), &session).unwrap();
    let mut numbers: Vec<i64> = found.iter().map(|pr| pr.number).collect();
    numbers.sort_unstable();
    assert_eq!(numbers, [1, 3]);
}
