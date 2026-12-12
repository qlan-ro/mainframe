#![allow(clippy::unwrap_used, reason = "Test fixtures and assertions")]

use crate::temporary_chat_lifecycle_support::{
    Harness, TestAdapter, get_chat, harness_with_db, rebuild_manager,
};
use mainframe_db::DatabaseManager;
use mainframe_server::Db;
use mainframe_types::chat::NewChat;
use mainframe_types::events::DaemonEvent;
use mainframe_types::settings::NotificationConfig;
use serde_json::json;

fn open(dir: &tempfile::TempDir) -> Db {
    let file = dir.path().join("cost.db");
    Db::spawn(move || DatabaseManager::open(&file)).unwrap()
}

fn create_chat(h: &Harness) -> String {
    let project_id = h.project_id.clone();
    h.db.call_blocking(move |d| {
        d.chats.create(&NewChat {
            project_id,
            adapter_id: "claude".into(),
            ..Default::default()
        })
    })
    .unwrap()
    .id
}

fn totals(h: &Harness, id: &str, turns: u32) -> (f64, f64) {
    let chat = get_chat(h, id);
    let id = id.to_owned();
    let segments =
        h.db.call_blocking(move |d| d.segments.list_wire(&id))
            .unwrap();
    assert_eq!(segments.len(), 1);
    let segment = &segments[0];
    assert_eq!(segment.turn_count, turns);
    let tokens = (i64::from(turns) * 1000, i64::from(turns) * 100);
    assert_eq!((chat.total_tokens_input, chat.total_tokens_output), tokens);
    assert_eq!(
        (segment.total_tokens_input, segment.total_tokens_output),
        tokens
    );
    (chat.total_cost, segment.total_cost)
}

fn result(subtype: &str, reading: f64) -> mainframe_types::adapter::SessionResult {
    serde_json::from_value(json!({
        "subtype": subtype, "total_cost_usd": reading,
        "usage": {"input_tokens": 1000, "output_tokens": 100}
    }))
    .unwrap()
}

async fn replay(
    h: &Harness,
    id: &str,
    readings: &[f64],
    costs: &mut Vec<(f64, f64)>,
) -> (String, String) {
    let (adapter, sinks) = TestAdapter::capturing("claude");
    let manager = rebuild_manager(h, adapter.clone());
    let mut config = NotificationConfig::default();
    config.chat.task_complete = true;
    manager.set_notification_config(config);
    manager.start_chat(id).await;
    let sink = sinks.try_recv().unwrap();
    let mut events = h.broadcast.subscribe();
    for reading in readings {
        sink.on_result(result("success", *reading));
        let stored = totals(h, id, costs.len() as u32 + 1);
        assert_eq!(manager.get_chat(id).unwrap().total_cost, stored.0);
        costs.push(stored);
    }
    let body = std::iter::from_fn(|| events.try_recv().ok())
        .filter_map(|event| match event {
            DaemonEvent::ChatNotification { body, .. } => Some(body),
            _ => None,
        })
        .last()
        .unwrap();
    let session = adapter.spawn_ids.lock().unwrap()[0].clone();
    (session, body)
}

#[tokio::test]
async fn cumulative_cost_counts_each_turn_once_across_restart() {
    let dir = tempfile::tempdir().unwrap();
    let mut h = harness_with_db(open(&dir));
    let id = create_chat(&h);
    let mut costs = Vec::new();
    let (first, _) = replay(&h, &id, &[0.0045, 0.009], &mut costs).await;
    drop(h.db);
    h.db = open(&dir);
    let (resumed, body) = replay(&h, &id, &[0.0135], &mut costs).await;
    assert_eq!(first, resumed);
    drop(h.db);
    h.db = open(&dir);
    assert_eq!(totals(&h, &id, 3), costs[2]);
    for ((chat, segment), expected) in costs.iter().zip([0.0045, 0.009, 0.0135]) {
        assert!(
            (chat - expected).abs() < 1e-10 && (segment - expected).abs() < 1e-10,
            "{costs:?}"
        );
    }
    assert_eq!(body, "Session finished (cost: $0.0045)");
}

#[tokio::test]
async fn errors_and_interruptions_count_spend_and_the_next_reading_recovers_a_failed_charge() {
    let h = crate::temporary_chat_lifecycle_support::harness();
    let id = create_chat(&h);
    let (adapter, sinks) = TestAdapter::capturing("claude");
    let manager = rebuild_manager(&h, adapter);
    manager.start_chat(&id).await;
    let sink = sinks.try_recv().unwrap();
    sink.on_result(result("error_during_execution", 1.0));
    assert_eq!(totals(&h, &id, 1), (1.0, 1.0));
    h.db.call_blocking(|d| {
        d.connection().execute_batch(
            "CREATE TEMP TRIGGER ignore_cost BEFORE UPDATE ON claude_session_costs
             BEGIN SELECT RAISE(IGNORE); END;",
        )?;
        Ok(())
    })
    .unwrap();
    sink.on_result(result("success", 3.0));
    assert_eq!(totals(&h, &id, 1), (1.0, 1.0));
    h.db.call_blocking(|d| {
        d.connection().execute_batch("DROP TRIGGER ignore_cost")?;
        Ok(())
    })
    .unwrap();
    sink.on_result(result("interrupted", 4.0));
    assert_eq!(totals(&h, &id, 2), (4.0, 4.0));
    assert_eq!(manager.get_chat(&id).unwrap().total_cost, 4.0);
}

#[tokio::test]
async fn a_failed_init_write_recovers_the_session_and_accounts_for_future_turns() {
    let h = crate::temporary_chat_lifecycle_support::harness();
    let id = create_chat(&h);
    h.db.call_blocking(|d| {
        d.connection().execute_batch(
            "CREATE TEMP TRIGGER fail_init BEFORE UPDATE OF native_session_id ON chat_native_sessions
             BEGIN SELECT RAISE(ABORT, 'init failed'); END;",
        )?;
        Ok(())
    })
    .unwrap();
    let (adapter, sinks) = TestAdapter::capturing("claude");
    let manager = rebuild_manager(&h, adapter.clone());
    manager.start_chat(&id).await;
    let sink = sinks.try_recv().unwrap();
    let session = adapter.spawn_ids.lock().unwrap()[0].clone();
    assert_eq!(
        manager.get_chat(&id).unwrap().vendor_session_id,
        Some(session.clone())
    );
    assert_eq!(get_chat(&h, &id).vendor_session_id, None);
    h.db.call_blocking(|d| {
        d.connection().execute_batch("DROP TRIGGER fail_init")?;
        Ok(())
    })
    .unwrap();
    sink.on_result(result("success", 2.0));
    assert_eq!(totals(&h, &id, 1), (2.0, 2.0));
    assert_eq!(get_chat(&h, &id).vendor_session_id, Some(session));
    sink.on_result(result("success", 3.0));
    assert_eq!(totals(&h, &id, 2), (3.0, 3.0));
}

#[tokio::test]
async fn a_textless_turn_reports_its_charge_instead_of_the_previous_answer() {
    let h = crate::temporary_chat_lifecycle_support::harness();
    let id = create_chat(&h);
    let (adapter, sinks) = TestAdapter::capturing("claude");
    let manager = rebuild_manager(&h, adapter);
    let mut config = NotificationConfig::default();
    config.chat.task_complete = true;
    manager.set_notification_config(config);
    manager.start_chat(&id).await;
    let sink = sinks.try_recv().unwrap();
    let mut events = h.broadcast.subscribe();
    sink.on_message(
        vec![serde_json::from_value(json!({"type": "text", "text": "first answer"})).unwrap()],
        None,
    );
    sink.on_result(result("success", 2.0));
    sink.on_result(result("success", 3.0));
    let bodies: Vec<_> = std::iter::from_fn(|| events.try_recv().ok())
        .filter_map(|event| match event {
            DaemonEvent::ChatNotification { body, .. } => Some(body),
            _ => None,
        })
        .collect();
    assert_eq!(bodies, ["first answer", "Session finished (cost: $1.0000)"]);
}
