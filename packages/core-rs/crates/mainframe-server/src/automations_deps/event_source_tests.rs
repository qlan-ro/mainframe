//! Which ends of a turn start an automation that waits for a finished session.

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use mainframe_automations::ports::{CuratedEvent, EventSource};
use mainframe_db::DatabaseManager;
use mainframe_types::events::{ChatUpdatedReason, DaemonEvent};
use tokio::sync::broadcast;

use super::bridges::DaemonEventSource;
use crate::db::Db;

const ROWS: &str = "
    INSERT INTO projects (id, name, path, created_at, last_opened_at) VALUES ('p', 'P', '/p', '', '');
    INSERT INTO chats (id, adapter_id, project_id, created_at, updated_at,
            automation_run_id, temporary, parent_chat_id, created_by_chat_id)
        VALUES ('mine', 'claude', 'p', '', '', NULL, 0, NULL, NULL),
        ('step', 'claude', 'p', '', '', 'run', 0, NULL, NULL),
        ('by-step', 'claude', 'p', '', '', NULL, 0, NULL, 'step'),
        ('later', 'claude', 'p', '', '', NULL, 0, NULL, 'by-step'),
        ('task', 'claude', 'p', '', '', NULL, 0, 'mine', 'mine'),
        ('side', 'claude', 'p', '', '', NULL, 1, 'mine', NULL),
        ('answer', 'claude', 'p', '', '', NULL, 0, NULL, NULL),
        ('fork', 'claude', 'p', '', '', NULL, 0, 'mine', NULL),
        ('launched', 'claude', 'p', '', '', NULL, 0, NULL, 'mine');
    INSERT INTO project_bots (id, project_id, name, created_at) VALUES ('bot', 'p', 'Finch', '');
    INSERT INTO project_bot_consults (bot_id, request_id, question, chat_id, home_chat_id, created_at)
        VALUES ('bot', 'q', 'Why?', 'answer', 'mine', '');";

fn stored() -> Db {
    Db::spawn(|| {
        let db = DatabaseManager::open(Path::new(":memory:"))?;
        db.connection().execute_batch(ROWS)?;
        Ok(db)
    })
    .unwrap()
}

#[tokio::test]
async fn only_the_sessions_a_person_works_with_start_an_automation() {
    let db = stored();
    let (tx, _rx) = broadcast::channel(16);
    let source: Arc<DaemonEventSource> = DaemonEventSource::spawn(tx.subscribe(), db.clone());
    let mut curated = source.subscribe();

    let end = async |id: &'static str, reason| {
        let chat = db.call(move |db| db.chats.get(id)).await.unwrap().unwrap();
        tx.send(DaemonEvent::ChatUpdated { chat, reason }).unwrap();
    };
    end("mine", None).await;
    for id in ["step", "by-step", "later", "task", "side", "answer", "fork"] {
        end(id, Some(ChatUpdatedReason::Completed)).await;
    }
    end("launched", Some(ChatUpdatedReason::Error)).await;

    for (id, reason) in [("fork", "completed"), ("launched", "error")] {
        let event = tokio::time::timeout(Duration::from_secs(1), curated.recv());
        let expected = CuratedEvent::SessionFinished {
            project_id: "p".into(),
            chat_id: id.into(),
            reason: reason.into(),
        };
        assert_eq!(event.await.unwrap().unwrap(), expected);
    }
}
