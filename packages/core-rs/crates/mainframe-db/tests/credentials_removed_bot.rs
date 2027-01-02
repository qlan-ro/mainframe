//! Which chats count as a removed bot's, and so may use no credential.
#![allow(clippy::unwrap_used, reason = "Test assertions and scenarios")]

use mainframe_db::{BotCreate, DatabaseManager, credential_grants};
use mainframe_types::chat::{ChatStatus, NewChat};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::project_bots::{CoordinatorReplacement, NewProjectBot};

use crate::support::{chat_on, memory_db, new_chat};

const BEFORE: &str = "2000-01-01T00:00:00.000Z";
const AFTER: &str = "2999-01-01T00:00:00.000Z";

/// `child`, which the agent of `parent` started at `at`.
fn started(db: &DatabaseManager, parent: &str, child: &str, at: &str) {
    db.chats.set_agent_lineage(child, parent, None).unwrap();
    let set = "UPDATE chats SET created_at = ?1 WHERE id = ?2";
    assert_eq!(db.connection().execute(set, [at, child]).unwrap(), 1);
}

fn works_for(db: &DatabaseManager, parent: &str, child: &str, role: &str, status: &str, at: &str) {
    db.connection()
        .execute(
            "INSERT INTO delegated_tasks (id, parent_chat_id, child_chat_id, role, status, depth,
             created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?6)",
            [&nanoid::nanoid!(), parent, child, role, status, at],
        )
        .unwrap();
}

/// A task of `parent`, as `delegate_task` stores it.
fn delegated(db: &DatabaseManager, parent: &str, child: &str, status: &str) {
    started(db, parent, child, BEFORE);
    let lineage = db.chats.set_agent_lineage(child, parent, Some(parent));
    lineage.unwrap();
    works_for(db, parent, child, "general", status, BEFORE);
}

fn gone(db: &DatabaseManager, chat: &str) -> bool {
    let found = credential_grants::chat_identity(db.connection(), chat).unwrap();
    found.unwrap().bot_removed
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
    let [task, below, finished, launched, late, silent, others, plain] =
        std::array::from_fn(|_| chat());
    delegated(&db, &direct, &task, "running");
    delegated(&db, &task, &below, "waiting");
    delegated(&db, &direct, &finished, "completed");
    delegated(&db, &other, &others, "running");
    for (child, at) in [(&launched, BEFORE), (&late, AFTER), (&silent, AFTER)] {
        started(&db, &direct, child, at);
    }
    // A later message to the earlier session owes a new report.
    for child in [&launched, &late] {
        works_for(&db, &direct, child, "session", "running", AFTER);
    }
    let all = [
        ("its conversation", &direct, true),
        ("a task it delegated", &task, true),
        ("a task below that one", &below, true),
        ("a session it started after it was removed", &late, true),
        ("one that owes it no report", &silent, true),
        ("a finished task", &finished, true),
        ("a session it started while it was there", &launched, false),
        ("another bot", &other, false),
        ("another bot's task", &others, false),
        ("an ordinary chat", &plain, false),
    ];
    for (case, chat, _) in all {
        assert!(!gone(&db, chat), "{case}, before the removal");
    }
    db.project_bots.remove_bot(&project, &removed).unwrap();
    for (case, chat, ends) in all {
        assert_eq!(gone(&db, chat), ends, "{case}");
    }
}

#[test]
fn an_earlier_conversation_of_a_removed_bot_ends_with_it() {
    let (db, project) = memory_db();
    let (bot, first) = bot(&db, &project, "Finch");
    let task = chat_on(&db, &project, "claude").id;
    delegated(&db, &first, &task, "running");
    let status = |status| {
        let patch = ChatPatch {
            status: Some(status),
            ..Default::default()
        };
        db.chats.update(&first, &patch).unwrap();
    };
    status(ChatStatus::Archived);
    assert_eq!(db.project_bots.live_conversation(&bot).unwrap(), None);
    let second = chat_on(&db, &project, "claude").id;
    db.project_bots.bind_conversation(&bot, &second).unwrap();
    status(ChatStatus::Active);
    let all = [&first, &task, &second];
    assert_eq!(all.map(|chat| gone(&db, chat)), [false; 3]);
    db.project_bots.remove_bot(&project, &bot).unwrap();
    assert_eq!(all.map(|chat| gone(&db, chat)), [true; 3]);
}

#[test]
fn a_chat_handed_over_from_home_stays_with_the_coordinator_it_had() {
    let (db, project) = memory_db();
    let coordinator = || {
        let bots = db.project_bots.directory(&project).unwrap().bots;
        bots.into_iter().find(|bot| bot.coordinator).unwrap().id
    };
    let first = coordinator();
    let handed = |at: &str| {
        let chat = chat_on(&db, &project, "claude").id;
        let handoff = "INSERT INTO assistant_handoffs (request_id, home_chat_id, project_id, mode,
             text, chat_id, created_at) VALUES (?2, 'home', ?1, 'ask', 'Hi', ?2, ?3)";
        let row = [project.as_str(), &chat, at];
        db.connection().execute(handoff, row).unwrap();
        chat
    };
    let (earlier, later) = (handed(BEFORE), handed(AFTER));
    let next = CoordinatorReplacement {
        previous_id: first.clone(),
        name: "Wren".into(),
        adapter_id: None,
        model: None,
        cloud_revision: None,
    };
    db.project_bots
        .replace_coordinator(&project, &next)
        .unwrap();
    let owner = |chat: &str| {
        let found = credential_grants::chat_identity(db.connection(), chat).unwrap();
        let found = found.unwrap();
        (found.bot_id, found.bot_removed)
    };
    assert_eq!(owner(&earlier), (None, true));
    assert_eq!(owner(&later), (Some(coordinator()), false));
}

/// Deleting what led to a chat does not make it anybody else's.
#[test]
fn a_chat_that_was_cut_off_stays_so_without_the_bots_project_or_chats() {
    type Deletes = fn(&DatabaseManager, &str, &str);
    let ways: [(&str, Deletes); 2] = [
        ("the project", |db, project, _| {
            db.projects.remove(project).unwrap();
        }),
        ("the chat between", |db, _, between| {
            db.chats.delete(between).unwrap();
        }),
    ];
    for (what, deletes) in ways {
        let (db, project) = memory_db();
        let other = db.projects.create("/other", None).unwrap().id;
        let (bot, direct) = bot(&db, &project, "Finch");
        let between = chat_on(&db, &project, "claude").id;
        let [early, late, task] = std::array::from_fn(|_| chat_on(&db, &other, "claude").id);
        started(&db, &direct, &between, AFTER);
        started(&db, &between, &late, AFTER);
        started(&db, &direct, &early, BEFORE);
        db.project_bots.remove_bot(&project, &bot).unwrap();
        deletes(&db, &project, &between);
        delegated(&db, &late, &task, "running");
        let all = [&early, &late, &task].map(|chat| gone(&db, chat));
        assert_eq!(all, [false, true, true], "without {what}");
    }
}

#[test]
fn nothing_starts_from_a_chat_that_is_deleted() {
    let (db, project) = memory_db();
    let creator = chat_on(&db, &project, "claude").id;
    let started = || {
        db.chats.create(&NewChat {
            created_by_chat_id: Some(creator.clone()),
            ..new_chat(&project)
        })
    };
    let chat = started().unwrap();
    assert_eq!(chat.orchestration.created_by_chat_id, Some(creator.clone()));
    db.chats.delete(&creator).unwrap();
    assert!(started().is_err());
    assert_eq!(db.chats.list(&project).unwrap().len(), 1);
}
