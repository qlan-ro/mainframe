#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_db::{ChatListFilters, DatabaseManager};
use mainframe_types::adapter::EffortLevel;
use mainframe_types::chat::{ChatStatus, NewChat, SessionTuning, TodoItem, TodoStatus};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::settings::ExecutionMode;

use crate::support::{ids, memory_db, new_chat, open};

fn todo(content: &str, status: TodoStatus) -> TodoItem {
    TodoItem {
        content: content.to_string(),
        status,
        active_form: format!("{content}ing"),
        priority: None,
    }
}

fn archive(db: &DatabaseManager, id: &str) {
    let patch = ChatPatch {
        status: Some(ChatStatus::Archived),
        ..Default::default()
    };
    db.chats.update(id, &patch).unwrap();
}

fn sorted(mut ids: Vec<String>) -> Vec<String> {
    ids.sort();
    ids
}

fn set_column(db: &DatabaseManager, column: &str, value: &str, id: &str) {
    let sql = format!("UPDATE chats SET {column} = ? WHERE id = ?");
    db.connection()
        .execute(&sql, rusqlite::params![value, id])
        .unwrap();
}

#[test]
fn todos_and_the_transcript_flag_read_back_through_get_and_list() {
    let (db, p) = memory_db();
    let chat = db.chats.create(&new_chat(&p)).unwrap();
    let old = [todo("Old", TodoStatus::Pending)];
    db.chats.update_todos(&chat.id, &old).unwrap();
    let todos = vec![
        todo("Write", TodoStatus::Completed),
        todo("Implement", TodoStatus::InProgress),
        todo("Review", TodoStatus::Pending),
    ];
    db.chats.update_todos(&chat.id, &todos).unwrap();
    let patch = ChatPatch {
        transcript_missing: Some(true),
        ..Default::default()
    };
    db.chats.update(&chat.id, &patch).unwrap();
    let fetched = db.chats.get(&chat.id).unwrap().unwrap();
    assert_eq!(fetched.todos, Some(todos.clone()), "get");
    let listed = &db.chats.list(&p).unwrap()[0];
    assert_eq!(listed.todos, Some(todos), "list todos");
    assert_eq!(
        listed.transcript_missing,
        Some(true),
        "list transcript flag"
    );
}

#[test]
fn list_all_spans_projects_newest_first_including_archived() {
    let (db, p1) = memory_db();
    let p2 = db.projects.create("/project/two", None).unwrap().id;
    let first = db.chats.create(&new_chat(&p1)).unwrap();
    let second = db.chats.create(&new_chat(&p2)).unwrap();
    let third = db.chats.create(&new_chat(&p1)).unwrap();
    archive(&db, &third.id);

    let all = db.chats.list_all().unwrap();
    assert_eq!(ids(all.clone()), vec![third.id, second.id, first.id]);
    assert_eq!(all[0].status, ChatStatus::Archived);
}

#[test]
fn list_filtered_hides_automation_temporary_and_archived_chats_but_list_does_not() {
    let (db, p) = memory_db();
    let manual = db.chats.create(&new_chat(&p)).unwrap();
    let automated = db
        .chats
        .create(&NewChat {
            automation_run_id: Some("run-42".to_string()),
            ..new_chat(&p)
        })
        .unwrap();
    let temp = db
        .chats
        .create(&NewChat {
            temporary: true,
            ..new_chat(&p)
        })
        .unwrap();
    let archived = db.chats.create(&new_chat(&p)).unwrap();
    archive(&db, &archived.id);
    assert_eq!(automated.automation_run_id.as_deref(), Some("run-42"));
    let fetched = db.chats.get(&automated.id).unwrap().unwrap();
    assert_eq!(fetched.automation_run_id.as_deref(), Some("run-42"));
    assert!(temp.temporary && db.chats.get(&temp.id).unwrap().unwrap().temporary);

    let listed = |filters: ChatListFilters| sorted(ids(db.chats.list_filtered(&filters).unwrap()));
    let default = listed(ChatListFilters::default());
    assert_eq!(default, vec![manual.id.clone()], "default");
    let with_temporary = listed(ChatListFilters {
        include_temporary: true,
        ..Default::default()
    });
    let expected = sorted(vec![manual.id.clone(), temp.id.clone()]);
    assert_eq!(with_temporary, expected, "include_temporary");
    let with_archived = listed(ChatListFilters {
        project_id: Some(p.clone()),
        include_archived: true,
        ..Default::default()
    });
    let expected = sorted(vec![manual.id.clone(), archived.id.clone()]);
    assert_eq!(with_archived, expected, "include_archived");
    // `list` backs project removal, which must also tear down temporary chats.
    let expected = sorted(vec![manual.id, automated.id, temp.id, archived.id]);
    assert_eq!(sorted(ids(db.chats.list(&p).unwrap())), expected, "list");
}

#[test]
fn dismissed_worktrees_dedupe_keep_order_stay_per_chat_and_survive_bad_json() {
    let (db, p) = memory_db();
    let chat = db.chats.create(&new_chat(&p)).unwrap();
    let other = db.chats.create(&new_chat(&p)).unwrap();
    assert!(
        db.chats
            .get_dismissed_worktrees(&chat.id)
            .unwrap()
            .is_empty()
    );
    assert!(
        db.chats
            .add_dismissed_worktree(&chat.id, "/wt/alpha")
            .unwrap()
    );
    assert!(
        db.chats
            .add_dismissed_worktree(&chat.id, "/wt/beta")
            .unwrap()
    );
    assert!(
        !db.chats
            .add_dismissed_worktree(&chat.id, "/wt/alpha")
            .unwrap()
    );
    assert_eq!(
        db.chats.get_dismissed_worktrees(&chat.id).unwrap(),
        vec!["/wt/alpha".to_string(), "/wt/beta".to_string()]
    );
    assert!(
        db.chats
            .get_dismissed_worktrees(&other.id)
            .unwrap()
            .is_empty()
    );

    set_column(&db, "dismissed_worktrees", "{not json", &other.id);
    assert!(
        db.chats
            .get_dismissed_worktrees(&other.id)
            .unwrap()
            .is_empty()
    );
    assert!(db.chats.add_dismissed_worktree(&other.id, "/wt/x").unwrap());
    assert_eq!(
        db.chats.get_dismissed_worktrees(&other.id).unwrap(),
        vec!["/wt/x".to_string()]
    );
}

#[test]
fn effort_and_permission_mode_persist_and_unknown_stored_values_read_as_none() {
    let (dir, db, p) = open();
    for level in [
        EffortLevel::None,
        EffortLevel::Minimal,
        EffortLevel::Low,
        EffortLevel::Medium,
        EffortLevel::High,
        EffortLevel::Xhigh,
        EffortLevel::Max,
        EffortLevel::Ultra,
    ] {
        let chat = db.chats.create(&new_chat(&p)).unwrap();
        let tuning = SessionTuning {
            effort: Some(Some(level)),
            ..Default::default()
        };
        let patch = ChatPatch {
            tuning,
            ..Default::default()
        };
        db.chats.update(&chat.id, &patch).unwrap();
        let fetched = db.chats.get(&chat.id).unwrap().unwrap();
        assert_eq!(fetched.tuning.effort, Some(Some(level)), "{level:?}");
    }

    let auto = db
        .chats
        .create(&NewChat {
            permission_mode: Some("auto".to_string()),
            ..new_chat(&p)
        })
        .unwrap();
    let bogus = db.chats.create(&new_chat(&p)).unwrap();
    set_column(&db, "effort", "turbo", &bogus.id);
    set_column(&db, "permission_mode", "turbo", &bogus.id);
    drop(db);
    let db = DatabaseManager::open(&dir.path().join("t.db")).unwrap();
    let auto = db.chats.get(&auto.id).unwrap().unwrap();
    assert_eq!(auto.permission_mode, Some(ExecutionMode::Auto));
    let bogus = db.chats.get(&bogus.id).unwrap().unwrap();
    assert_eq!(bogus.tuning.effort, None, "bogus effort");
    assert_eq!(bogus.permission_mode, None, "bogus permission mode");
}

#[test]
fn delete_removes_the_chat_and_cascades_its_tags() {
    let (db, p) = memory_db();
    let chat = db.chats.create(&new_chat(&p)).unwrap();
    db.chat_tags
        .set_for_chat(&chat.id, &["alpha".to_string()], &db.tags)
        .unwrap();

    db.chats.delete(&chat.id).unwrap();

    assert!(db.chats.get(&chat.id).unwrap().is_none());
    let count: i64 = db
        .connection()
        .query_row(
            "SELECT COUNT(*) FROM chat_tags WHERE chat_id = ?",
            [&chat.id],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(count, 0);
}

#[test]
fn clear_worktree_drops_the_binding_so_the_chat_rebinds_to_the_project_root() {
    let (db, p) = memory_db();
    let chat = db.chats.create(&new_chat(&p)).unwrap();
    let patch = ChatPatch {
        worktree_path: Some(Some("/project/.worktrees/feat-x".to_string())),
        branch_name: Some(Some("feat-x".to_string())),
        base_branch: Some(Some("main".to_string())),
        ..Default::default()
    };
    db.chats.update(&chat.id, &patch).unwrap();

    db.chats.clear_worktree(&chat.id).unwrap();

    let loaded = db.chats.get(&chat.id).unwrap().unwrap();
    assert_eq!(loaded.worktree_path, None);
    assert_eq!(loaded.branch_name, None);
    assert_eq!(loaded.base_branch, None);
}

#[test]
fn a_restart_marks_the_chats_it_cut_off_and_lists_those_that_can_go_on() {
    let (db, project) = memory_db();
    let [mine, quiet, run, child] =
        std::array::from_fn(|_| db.chats.create(&new_chat(&project)).unwrap().id);
    let (mine, quiet, run, child) = (&*mine, &*quiet, &*run, &*child);
    for id in [mine, run, child] {
        set_column(&db, "process_state", "working", id);
    }
    set_column(&db, "automation_run_id", "r1", run);
    set_column(&db, "parent_chat_id", mine, child);
    set_column(&db, "created_by_chat_id", mine, child);
    assert_eq!(db.chats.reset_working_to_idle(5).unwrap(), 3);
    assert_eq!(db.chats.stopped().unwrap(), [mine]);
    let failed = |id: &str| db.chats.get(id).unwrap().unwrap().failure_reason;
    assert!(failed(mine).is_some() && failed(child).is_some() && failed(quiet).is_none());
}
