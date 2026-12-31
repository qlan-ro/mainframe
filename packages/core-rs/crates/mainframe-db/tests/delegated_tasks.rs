//! `DelegatedTasksRepository` (migration 32).
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_types::adapter::EffortLevel;
use mainframe_types::orchestration::{DelegatedTask, TaskDelivery, TaskRole, TaskStatus};

use crate::support::{memory_db, new_chat};

fn task(id: &str, parent: &str, child: &str, created_at: &str) -> DelegatedTask {
    DelegatedTask {
        id: id.into(),
        parent_chat_id: parent.into(),
        child_chat_id: child.into(),
        client_request_id: None,
        title: Some("Review".into()),
        role: TaskRole::Review,
        status: TaskStatus::Running,
        depth: 1,
        summary: None,
        error: None,
        cancel_reason: None,
        delivery: TaskDelivery::Pending,
        created_at: created_at.into(),
        updated_at: created_at.into(),
        completed_at: None,
        effort: None,
    }
}

#[test]
fn insert_get_update_and_list_round_trip() {
    let (db, _) = memory_db();
    let mut row = task("t1", "p", "c1", "1");
    row.client_request_id = Some("key".into());
    db.delegated_tasks.insert(&row).unwrap();
    assert_eq!(db.delegated_tasks.get("t1").unwrap(), Some(row.clone()));
    assert_eq!(
        db.delegated_tasks.get_by_child("c1").unwrap(),
        Some(row.clone())
    );
    assert_eq!(
        db.delegated_tasks.find_by_request("p", "key").unwrap(),
        Some(row.clone())
    );
    assert_eq!(
        db.delegated_tasks.find_by_request("other", "key").unwrap(),
        None
    );

    row.effort = Some(EffortLevel::Xhigh);
    row.status = TaskStatus::Completed;
    row.summary = Some("done".into());
    row.delivery = TaskDelivery::Owed;
    row.completed_at = Some("2".into());
    db.delegated_tasks.update(&row).unwrap();
    assert_eq!(db.delegated_tasks.get("t1").unwrap(), Some(row));
    assert_eq!(db.delegated_tasks.list_owed().unwrap().len(), 1);
    assert!(db.delegated_tasks.list_nonterminal().unwrap().is_empty());

    for (id, at) in [("t2", "3"), ("t3", "2")] {
        let child = format!("c{id}");
        db.delegated_tasks
            .insert(&task(id, "p", &child, at))
            .unwrap();
    }
    let newest: Vec<String> = db
        .delegated_tasks
        .list_by_parent("p", 2)
        .unwrap()
        .into_iter()
        .map(|t| t.id)
        .collect();
    assert_eq!(
        newest,
        vec!["t2", "t3"],
        "list_by_parent is newest first and bounded"
    );
}

#[test]
fn boot_interrupts_unfinished_tasks_and_drops_their_delivery() {
    let (db, _) = memory_db();
    db.delegated_tasks
        .insert(&task("live", "p", "c1", "1"))
        .unwrap();
    let mut done = task("done", "p", "c2", "1");
    done.status = TaskStatus::Completed;
    done.delivery = TaskDelivery::Owed;
    db.delegated_tasks.insert(&done).unwrap();

    assert_eq!(db.delegated_tasks.interrupt_unfinished("9").unwrap(), 1);
    let live = db.delegated_tasks.get("live").unwrap().unwrap();
    assert_eq!(live.status, TaskStatus::Interrupted);
    assert_eq!(live.delivery, TaskDelivery::Dropped);
    assert_eq!(live.completed_at.as_deref(), Some("9"));
    let done = db.delegated_tasks.get("done").unwrap().unwrap();
    assert_eq!(done.delivery, TaskDelivery::Owed);
}

#[test]
fn fork_side_and_delegated_children_coexist_under_one_parent() {
    let (db, project) = memory_db();
    let parent = db.chats.create(&new_chat(&project)).unwrap();
    let (side, _) = db.chats.find_or_create_side_chat(&parent).unwrap();
    let first = db.chats.create(&new_chat(&project)).unwrap();
    let second = db.chats.create(&new_chat(&project)).unwrap();
    for child in [&first, &second] {
        db.chats
            .set_agent_lineage(&child.id, &parent.id, Some(&parent.id))
            .unwrap();
    }
    db.delegated_tasks
        .insert(&task("t1", &parent.id, &first.id, "1"))
        .unwrap();
    db.delegated_tasks
        .insert(&task("t2", &parent.id, &second.id, "2"))
        .unwrap();

    let mut done = task("t2", &parent.id, &second.id, "2");
    done.status = TaskStatus::Completed;
    done.completed_at = Some("ended".into());
    db.delegated_tasks.update(&done).unwrap();

    let first_row = db.chats.get(&first.id).unwrap().unwrap();
    let delegation = first_row.orchestration.delegation.unwrap();
    assert_eq!(delegation.task_id, "t1");
    assert_eq!(delegation.role, TaskRole::Review);
    assert_eq!(delegation.status, TaskStatus::Running);
    assert_eq!(delegation.completed_at, None);
    assert_eq!(
        first_row.orchestration.created_by_chat_id.as_deref(),
        Some(parent.id.as_str())
    );
    let second_row = db.chats.get(&second.id).unwrap().unwrap();
    let ended = second_row.orchestration.delegation.unwrap();
    assert_eq!(ended.status, TaskStatus::Completed);
    assert_eq!(ended.completed_at.as_deref(), Some("ended"));
    // Only unfinished tasks count toward the parent's waiting derivation.
    let parent_row = db.chats.get(&parent.id).unwrap().unwrap();
    assert!(parent_row.orchestration.has_running_delegated_task);
    assert_eq!(
        parent_row.orchestration.active_child_ids,
        vec![first.id.clone()]
    );
    assert!(parent_row.orchestration.delegation.is_none());
    let mut waiting = task("t1", &parent.id, &first.id, "1");
    waiting.status = TaskStatus::Waiting;
    db.delegated_tasks.update(&waiting).unwrap();
    let waiting_parent = db.chats.get(&parent.id).unwrap().unwrap();
    assert!(!waiting_parent.orchestration.has_running_delegated_task);
    let side_row = db.chats.get(&side.id).unwrap().unwrap();
    assert!(side_row.orchestration.delegation.is_none());
    assert!(side.temporary);
}

#[test]
fn a_parent_reads_every_open_descendant_but_not_past_a_finished_task() {
    let (db, project) = memory_db();
    let chat = || db.chats.create(&new_chat(&project)).unwrap();
    let (root, child, grandchild, done, under_done) = (chat(), chat(), chat(), chat(), chat());
    let edges = [
        ("t1", &root, &child),
        ("t2", &child, &grandchild),
        ("t3", &root, &done),
        ("t4", &done, &under_done),
    ];
    for (id, parent, kid) in edges {
        db.delegated_tasks
            .insert(&task(id, &parent.id, &kid.id, id))
            .unwrap();
    }
    let mut finished = task("t3", &root.id, &done.id, "t3");
    finished.status = TaskStatus::Completed;
    db.delegated_tasks.update(&finished).unwrap();

    // A task chat has no sidebar row, so its gate must reach the top-level
    // chat that lists it: the walk spans grandchildren, and a finished task
    // ends its branch.
    let mut ids = db
        .chats
        .get(&root.id)
        .unwrap()
        .unwrap()
        .orchestration
        .active_child_ids;
    ids.sort();
    let mut expected = vec![child.id.clone(), grandchild.id.clone()];
    expected.sort();
    assert_eq!(ids, expected);
    let child_row = db.chats.get(&child.id).unwrap().unwrap();
    assert_eq!(
        child_row.orchestration.active_child_ids,
        vec![grandchild.id]
    );
}

#[test]
fn a_steer_attempt_survives_until_its_delivery_settles() {
    let (db, _) = memory_db();
    let mut owed = task("t1", "p", "c1", "1");
    owed.status = TaskStatus::Completed;
    owed.delivery = TaskDelivery::Owed;
    db.delegated_tasks.insert(&owed).unwrap();
    let mut other = task("t2", "p", "c2", "2");
    other.status = TaskStatus::Completed;
    other.delivery = TaskDelivery::Owed;
    db.delegated_tasks.insert(&other).unwrap();

    let ids = ["t1".to_owned(), "t2".to_owned()];
    db.delegated_tasks
        .set_steer_attempt(&ids, Some("in-1"))
        .unwrap();
    assert_eq!(
        db.delegated_tasks.list_owed_steer_attempts().unwrap(),
        [("t1".into(), "in-1".into()), ("t2".into(), "in-1".into())]
    );

    // Rewriting an owed task keeps its attempt; any other delivery clears it.
    owed.updated_at = "3".into();
    db.delegated_tasks.update(&owed).unwrap();
    owed.delivery = TaskDelivery::Delivered;
    db.delegated_tasks.update(&owed).unwrap();
    assert_eq!(
        db.delegated_tasks.list_owed_steer_attempts().unwrap(),
        [("t2".into(), "in-1".into())]
    );

    db.delegated_tasks
        .set_steer_attempt(&ids[1..], None)
        .unwrap();
    assert!(
        db.delegated_tasks
            .list_owed_steer_attempts()
            .unwrap()
            .is_empty()
    );
}

#[test]
fn a_started_chats_reports_count_as_no_task_and_stay_owed_after_a_restart() {
    let (db, project) = memory_db();
    let chat = || db.chats.create(&new_chat(&project)).unwrap().id;
    let (starter, started) = (chat(), chat());
    let report = |id: &str| {
        let mut report = task(id, &starter, &started, id);
        report.role = TaskRole::Session;
        report
    };
    let mut first = report("r1");
    db.delegated_tasks.insert(&first).unwrap();
    first.status = TaskStatus::Completed;
    first.delivery = TaskDelivery::Delivered;
    db.delegated_tasks.update(&first).unwrap();
    db.delegated_tasks.insert(&report("r2")).unwrap();

    let view = |id: &str| db.chats.get(id).unwrap().unwrap();
    assert!(view(&started).orchestration.delegation.is_none());
    assert!(view(&starter).orchestration.active_child_ids.is_empty());
    assert!(db.delegated_tasks.get_by_child(&started).unwrap().is_none());
    assert!(
        db.delegated_tasks
            .list_by_parent(&starter, 9)
            .unwrap()
            .is_empty()
    );
    assert!(db.delegated_tasks.list_nonterminal().unwrap().is_empty());
    let awaited = || {
        let rows = db.delegated_tasks.list_awaited(&starter).unwrap();
        rows.into_iter().map(|t| t.id).collect::<Vec<_>>()
    };
    assert_eq!(awaited(), ["r2"]);

    db.delegated_tasks.interrupt_unfinished("9").unwrap();
    let cut_off = db.delegated_tasks.get("r2").unwrap().unwrap();
    assert_eq!(
        (cut_off.status, cut_off.delivery),
        (TaskStatus::Interrupted, TaskDelivery::Owed)
    );
    assert_eq!(awaited(), ["r2"]);

    let mut second_task = task("t1", &starter, &started, "1");
    db.delegated_tasks.insert(&second_task).unwrap();
    second_task.id = "t2".into();
    assert!(
        db.delegated_tasks.insert(&second_task).is_err(),
        "a chat still runs at most one task"
    );
    db.chats.delete(&started).unwrap();
    assert!(awaited().is_empty());
}
