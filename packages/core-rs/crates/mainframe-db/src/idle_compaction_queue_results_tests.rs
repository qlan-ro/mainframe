use super::super::tests::{delivery, task_result};
use super::super::{DeliveryState, ResultAction, list, reconcile_result};
use super::*;
use crate::DatabaseManager;
use mainframe_types::orchestration::QueuedTaskResult;

#[test]
fn withdrawing_a_result_acknowledges_its_task_with_the_row_change_or_not_at_all() {
    // (case, row's tasks, row state, attempt read, store fails, withdrawn, results the row keeps, a's delivery)
    let cases = [
        (
            "single",
            false,
            DeliveryState::Pending,
            None,
            false,
            true,
            None,
            "acknowledged",
        ),
        (
            "batch",
            true,
            DeliveryState::Pending,
            None,
            false,
            true,
            Some(1),
            "acknowledged",
        ),
        (
            "in flight",
            false,
            DeliveryState::Unconfirmed,
            None,
            false,
            false,
            Some(1),
            "queued",
        ),
        (
            "single, write fails",
            false,
            DeliveryState::Pending,
            None,
            true,
            false,
            Some(1),
            "queued",
        ),
        (
            "moved on since it was read",
            false,
            DeliveryState::Pending,
            Some("earlier"),
            false,
            false,
            Some(1),
            "queued",
        ),
        (
            "batch, write fails",
            true,
            DeliveryState::Pending,
            None,
            true,
            false,
            Some(2),
            "queued",
        ),
    ];
    for (case, batch, state, read, fails, withdrawn, left, settled) in cases {
        let db = DatabaseManager::open(std::path::Path::new(":memory:")).unwrap();
        db.connection().execute_batch("
            INSERT INTO projects(id,name,path,created_at,last_opened_at) VALUES ('p','p','/p','','');
            INSERT INTO chats(id,project_id,adapter_id,status,created_at,updated_at)
                VALUES ('c','p','claude','active','','');
            INSERT INTO delegated_tasks(id,parent_chat_id,child_chat_id,status,depth,delivery,created_at,updated_at)
                VALUES ('a','c','a-child','completed',1,'owed','',''), ('b','c','b-child','completed',1,'owed','','');
        ").unwrap();
        let mut row = result_row(batch);
        assert!(
            put_task_result(db.connection(), "c", &row).unwrap(),
            "{case}"
        );
        row.set_delivery(state);
        put(db.connection(), "c", &row).unwrap();
        if fails {
            db.connection().execute_batch("
                CREATE TEMP TRIGGER no_ack BEFORE UPDATE OF delivery ON delegated_tasks
                    WHEN NEW.delivery = 'acknowledged' BEGIN SELECT RAISE(ABORT, 'disk I/O error'); END;
            ").unwrap();
        }
        row.attempt = read.map(str::to_owned);
        let outcome = reconcile_result(
            db.connection(),
            "c",
            &row,
            ResultAction::Acknowledge("a".into()),
        );
        assert_eq!(outcome.is_err(), fails, "{case}");
        assert_eq!(outcome.is_ok_and(|at| at.is_some()), withdrawn, "{case}");
        let rows = list(db.connection(), "c").unwrap();
        let kept = rows.first().map(|r| r.task_results.len());
        assert_eq!((rows.len() <= 1, kept), (true, left), "{case}");
        assert_eq!(delivery(&db, "a"), settled, "{case}");
        assert_eq!(
            delivery(&db, "b"),
            if batch { "queued" } else { "owed" },
            "{case}"
        );
    }
}

fn result_row(batch: bool) -> QueuedInput {
    let mut row = task_result("row", "a");
    row.command = None;
    row.images.clear();
    row.attachment_ids = None;
    row.text_prefix.clear();
    row.message
        .metadata
        .get_or_insert_default()
        .insert("taskResultTitle".into(), serde_json::json!("Result"));
    if batch {
        row.task_results.push(QueuedTaskResult {
            task_id: "b".into(),
            child_chat_id: "b-child".into(),
        });
    }
    let body = row.task_results.iter().map(|r| format!(
        "<mainframe-task-result task=\"{}\" chat=\"{}\" status=\"completed\">\nok\n</mainframe-task-result>",
        r.task_id, r.child_chat_id
    )).collect::<Vec<_>>().join("\n\n");
    row.edit_content(&body, None, None);
    row
}

#[test]
fn a_stale_dispatch_cannot_restore_an_acknowledged_result_or_overwrite_a_new_attempt() {
    let db = DatabaseManager::open(std::path::Path::new(":memory:")).unwrap();
    let conn = db.connection();
    conn.execute_batch("
        INSERT INTO projects(id,name,path,created_at,last_opened_at) VALUES ('p','p','/p','','');
        INSERT INTO chats(id,project_id,adapter_id,status,created_at,updated_at) VALUES ('c','p','claude','active','','');
        INSERT INTO delegated_tasks(id,parent_chat_id,child_chat_id,status,depth,delivery,created_at,updated_at)
            VALUES ('a','c','a-child','completed',1,'owed','',''), ('b','c','b-child','completed',1,'owed','','');
    ").unwrap();
    let original = result_row(true);
    assert!(put_task_result(conn, "c", &original).unwrap());
    let act = |row, action| reconcile_result(conn, "c", row, action).unwrap();
    let ack = act(&original, ResultAction::Acknowledge("a".into())).unwrap();
    let unread = ack.remaining.unwrap();
    assert!(act(&original, ResultAction::Dispatch("stale".into())).is_none());
    assert_eq!(list(conn, "c").unwrap(), std::slice::from_ref(&unread));
    let claim = act(&unread, ResultAction::Dispatch("winner".into())).unwrap();
    assert!(act(&unread, ResultAction::Acknowledge("b".into())).is_none());
    assert_eq!(list(conn, "c").unwrap(), [claim.remaining.unwrap()]);
    assert_eq!(delivery(&db, "a"), "acknowledged");
    assert_eq!(delivery(&db, "b"), "queued");
}
