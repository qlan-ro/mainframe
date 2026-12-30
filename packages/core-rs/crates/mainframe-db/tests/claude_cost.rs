#![allow(clippy::unwrap_used, reason = "Test fixtures and assertions")]

use crate::chat_segments_switch::switch_to_codex;
use crate::support::{chat_on, open, set_session};
use mainframe_db::chats::{PendingClaudeInit, TurnResult};
use mainframe_db::{DatabaseManager, SegmentResultDelta};
use mainframe_types::chat::ProcessState;
use mainframe_types::segment::{
    OpenNative, OpenSegment, SegmentKind, SwitchCommit, SwitchSettings,
};

fn turn(cost: Option<f64>) -> TurnResult {
    TurnResult {
        failed_at: None,
        failure_reason: None,
        stopped_by: None,
        unread: false,
        last_answer: Some("Checks passed".into()),
        pending_init: None,
        reported_cost: cost,
        tokens_input: 10,
        tokens_output: 4,
        first_message_id: Some("user".into()),
        last_message_id: Some("answer".into()),
        context_tokens: Some(50),
        process_state: ProcessState::Idle,
        updated_at: "2026-12-12T10:00:00Z".into(),
    }
}

#[test]
fn upgrade_keeps_history_and_counts_the_first_reading_in_full() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("old.db");
    let conn = rusqlite::Connection::open(&file).unwrap();
    mainframe_db::migrations::run_migrations(&conn, 30).unwrap();
    conn.execute_batch(
        "INSERT INTO projects (id, name, path, created_at, last_opened_at)
         VALUES ('p', 'p', '/p', 't', 't');
         INSERT INTO chats (id, adapter_id, project_id, claude_session_id, created_at, updated_at, total_cost)
         VALUES ('old', 'claude', 'p', 'a', 't', 't', 7.0);",
    ).unwrap();
    mainframe_db::migrations::run_migrations(&conn, 46).unwrap();
    drop(conn);
    let db = DatabaseManager::open(&file).unwrap();
    assert_eq!(db.chats.get("old").unwrap().unwrap().total_cost, 7.0);
    let result = db
        .chats
        .record_claude_result("old", "a", &turn(Some(2.0)))
        .unwrap();
    assert_eq!((result.charge, result.total_cost), (2.0, 9.0));
    assert_eq!(
        db.chats.get("old").unwrap().unwrap().last_answer.as_deref(),
        Some("Checks passed")
    );
    assert_eq!(db.segments.list_wire("old").unwrap()[0].total_cost, 9.0);
    db.chats.delete("old").unwrap();
    let left: i64 = db
        .connection()
        .query_row("SELECT count(*) FROM claude_session_costs", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(left, 0);
}

#[test]
fn resets_count_the_new_value_and_missing_cost_keeps_the_baseline() {
    let (_dir, db, pid) = open();
    let id = chat_on(&db, &pid, "claude").id;
    set_session(&db, &id, "a");
    for (case, reading, charge) in [
        ("initial", Some(5.0), 5.0),
        ("unchanged", Some(5.0), 0.0),
        ("unknown", None, 0.0),
        ("after gap", Some(7.0), 2.0),
        ("reset", Some(2.0), 2.0),
        ("after reset", Some(3.0), 1.0),
        ("zero", Some(0.0), 0.0),
        ("after zero", Some(4.0), 4.0),
    ] {
        let result = db
            .chats
            .record_claude_result(&id, "a", &turn(reading))
            .unwrap();
        assert_eq!(result.charge, charge, "{case}");
    }
    let segment = db.segments.list_wire(&id).unwrap().remove(0);
    assert_eq!((segment.turn_count, segment.total_cost), (8, 14.0));
    let chat = db.chats.get(&id).unwrap().unwrap();
    for (input, output) in [
        (segment.total_tokens_input, segment.total_tokens_output),
        (chat.total_tokens_input, chat.total_tokens_output),
    ] {
        assert_eq!((input, output), (80, 32));
    }
    let second = chat_on(&db, &pid, "claude").id;
    set_session(&db, &second, "a");
    assert_eq!(
        db.chats
            .record_claude_result(&second, "a", &turn(Some(5.0)))
            .unwrap()
            .charge,
        5.0
    );
}

#[test]
fn a_new_segment_resuming_claude_reuses_its_baseline() {
    let (_dir, db, pid) = open();
    let id = chat_on(&db, &pid, "claude").id;
    set_session(&db, &id, "a");
    db.chats
        .record_claude_result(&id, "a", &turn(Some(5.0)))
        .unwrap();
    let layout = db
        .segments
        .commit_switch(&switch_to_codex(&db, &id))
        .unwrap();
    set_session(&db, &id, "a");
    assert!(
        db.chats
            .record_claude_result(&id, "a", &turn(Some(9.0)))
            .is_err()
    );
    db.segments
        .add_result(&id, &SegmentResultDelta::default())
        .unwrap();
    let back = SwitchCommit {
        open_segment: Some(OpenSegment {
            id: "return".into(),
            ordinal: 2,
            kind: SegmentKind::ProviderSwitch,
            native: OpenNative::Existing(layout.segments[0].native_session_ref.clone()),
        }),
        settings: SwitchSettings {
            adapter_id: "claude".into(),
            ..Default::default()
        },
        ..switch_to_codex(&db, &id)
    };
    db.segments.commit_switch(&back).unwrap();
    let result = db
        .chats
        .record_claude_result(&id, "a", &turn(Some(8.0)))
        .unwrap();
    assert_eq!((result.charge, result.total_cost), (3.0, 8.0));
    let segments = db.segments.list_wire(&id).unwrap();
    assert_eq!(
        segments.iter().map(|s| s.total_cost).collect::<Vec<_>>(),
        [5.0, 0.0, 3.0]
    );
}

#[test]
fn a_replaced_session_starts_independently_and_rejects_late_results() {
    let (_dir, db, pid) = open();
    let id = chat_on(&db, &pid, "claude").id;
    set_session(&db, &id, "a");
    db.chats
        .record_claude_result(&id, "a", &turn(Some(5.0)))
        .unwrap();
    db.chats.clear_session(&id).unwrap();
    set_session(&db, &id, "a");
    set_session(&db, &id, "b");
    assert!(
        db.chats
            .record_claude_result(&id, "a", &turn(Some(7.0)))
            .is_err()
    );
    let result = db
        .chats
        .record_claude_result(&id, "b", &turn(Some(8.0)))
        .unwrap();
    assert_eq!((result.charge, result.total_cost), (8.0, 13.0));
    let segments = db.segments.list_wire(&id).unwrap();
    assert_eq!((segments[2].turn_count, segments[2].total_cost), (1, 8.0));
}

#[test]
fn a_failed_segment_update_rolls_back_the_whole_turn_before_retry() {
    let (dir, db, pid) = open();
    let id = chat_on(&db, &pid, "claude").id;
    set_session(&db, &id, "a");
    db.chats
        .record_claude_result(&id, "a", &turn(Some(2.0)))
        .unwrap();
    let before = db.chats.get(&id).unwrap();
    let layout = db.segments.layout(&id).unwrap();
    db.connection()
        .execute_batch(
            "CREATE TEMP TRIGGER fail_turn BEFORE UPDATE ON chat_segments
         BEGIN SELECT RAISE(ABORT, 'segment update failed'); END;",
        )
        .unwrap();
    let mut next = turn(Some(5.0));
    next.context_tokens = Some(90);
    next.last_message_id = Some("last".into());
    assert!(db.chats.record_claude_result(&id, "a", &next).is_err());
    drop(db);
    let db = DatabaseManager::open(&dir.path().join("t.db")).unwrap();
    assert_eq!(db.chats.get(&id).unwrap(), before);
    assert_eq!(db.segments.layout(&id).unwrap(), layout);
    let result = db.chats.record_claude_result(&id, "a", &next).unwrap();
    assert_eq!((result.charge, result.total_cost), (3.0, 5.0));
    let chat = db.chats.get(&id).unwrap().unwrap();
    assert_eq!(
        (chat.total_tokens_input, chat.last_context_tokens_input),
        (20, 90)
    );
    let layout = db.segments.layout(&id).unwrap();
    let segment = layout.active().unwrap();
    assert_eq!((segment.turn_count, segment.total_cost), (2, 5.0));
    assert_eq!(segment.last_message_id.as_deref(), Some("last"));
    assert_eq!(layout.natives[0].last_context_tokens_input, Some(90));
}

fn assert_rejected(db: &DatabaseManager, id: &str, next: &TurnResult, case: &str) {
    let chat = db.chats.get(id).unwrap();
    let layout = db.segments.layout(id).unwrap();
    assert!(
        db.chats.record_claude_result(id, "a", next).is_err(),
        "{case}"
    );
    assert_eq!(db.chats.get(id).unwrap(), chat, "{case}");
    assert_eq!(db.segments.layout(id).unwrap(), layout, "{case}");
}

#[test]
fn init_recovery_requires_the_original_unbound_owned_segment() {
    let (_dir, db, pid) = open();
    let id = chat_on(&db, &pid, "claude").id;
    let layout = db.segments.layout(&id).unwrap();
    let active = layout.active().unwrap();
    let mut next = turn(Some(2.0));
    assert_rejected(&db, &id, &next, "no init");
    let init = PendingClaudeInit {
        session_id: "a".into(),
        segment_id: active.id.clone(),
        native_ref: active.native_session_ref.clone(),
    };
    next.pending_init = Some(PendingClaudeInit {
        session_id: "b".into(),
        ..init.clone()
    });
    assert_rejected(&db, &id, &next, "wrong session");
    next.pending_init = Some(PendingClaudeInit {
        segment_id: "closed".into(),
        ..init.clone()
    });
    assert_rejected(&db, &id, &next, "different segment");
    next.pending_init = Some(init);
    let setup = |sql: &str| db.connection().execute_batch(sql).unwrap();
    setup(
        "CREATE TEMP TRIGGER ignore_cost BEFORE INSERT ON claude_session_costs
           BEGIN SELECT RAISE(IGNORE); END;",
    );
    assert_rejected(&db, &id, &next, "ignored insert");
    setup("DROP TRIGGER ignore_cost");
    setup("UPDATE chat_native_sessions SET borrowed_from_chat_id = 'parent'");
    assert_rejected(&db, &id, &next, "borrowed");
    setup("UPDATE chat_native_sessions SET borrowed_from_chat_id = NULL");
    set_session(&db, &id, "b");
    assert_rejected(&db, &id, &next, "rebound");
    db.segments.replace_active_native(&id).unwrap();
    assert_rejected(&db, &id, &next, "replaced");
}
