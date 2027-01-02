//! Which chats count as a removed bot's, and so may use no credential.
#![allow(clippy::unwrap_used, reason = "Test assertions and scenarios")]

use mainframe_db::{BotCreate, DatabaseManager, credential_grants};
use mainframe_types::project_bots::NewProjectBot;

use crate::support::{chat_on, memory_db};

fn works_for(db: &DatabaseManager, parent: &str, child: &str, role: &str, status: &str, at: &str) {
    db.connection()
        .execute(
            "INSERT INTO delegated_tasks (id, parent_chat_id, child_chat_id, role, status, depth,
             created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?6)",
            [&nanoid::nanoid!(), parent, child, role, status, at],
        )
        .unwrap();
}

/// A bot with a conversation, which is the chat it returns.
fn bot(db: &DatabaseManager, project: &str, name: &str) -> (String, String) {
    let new = NewProjectBot {
        name: name.into(),
        adapter_id: "claude".into(),
        ..Default::default()
    };
    let BotCreate::Created(bot) = db.project_bots.create(project, &new).unwrap() else {
        panic!("{name} is free")
    };
    let chat = chat_on(db, project, "claude").id;
    db.project_bots.bind_conversation(&bot.id, &chat).unwrap();
    (bot.id, chat)
}

#[test]
fn a_removed_bots_work_ends_with_it_and_nobody_elses_does() {
    let (db, project) = memory_db();
    let (removed, direct) = bot(&db, &project, "Finch");
    let (_, other) = bot(&db, &project, "Wren");
    let chat = || chat_on(&db, &project, "claude").id;
    let (before, after) = ("2000-01-01T00:00:00.000Z", "2999-01-01T00:00:00.000Z");
    let [task, below, finished, launched, late, others, plain] = std::array::from_fn(|_| chat());
    for (parent, child, role, status, at) in [
        (&direct, &task, "general", "running", before),
        (&task, &below, "review", "waiting", before),
        (&direct, &finished, "general", "completed", before),
        (&direct, &launched, "session", "running", before),
        (&direct, &late, "session", "running", after),
        (&other, &others, "general", "running", before),
    ] {
        works_for(&db, parent, child, role, status, at);
    }
    let gone = |chat: &String| {
        let found = credential_grants::chat_identity(db.connection(), chat).unwrap();
        found.unwrap().bot_removed
    };
    let all = [
        ("its conversation", &direct, true),
        ("a task it delegated", &task, true),
        ("a task below that one", &below, true),
        ("a session it started after it was removed", &late, true),
        ("a finished task", &finished, true),
        ("a session it started while it was there", &launched, false),
        ("another bot", &other, false),
        ("another bot's task", &others, false),
        ("an ordinary chat", &plain, false),
    ];
    for (case, chat, _) in all {
        assert!(!gone(chat), "{case}, before the removal");
    }
    db.project_bots.remove_bot(&project, &removed).unwrap();
    for (case, chat, ends) in all {
        assert_eq!(gone(chat), ends, "{case}");
    }
}
