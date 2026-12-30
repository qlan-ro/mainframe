//! A history refresh, a restart, and the prompts the maintenance queue still holds.
use super::super::segment_fake::{FakeStore, native, segment};
use super::*;
use super::{cold_manager, history, run_a_turn};
use crate::test_support::FakeSession;
use mainframe_types::segment::{SegmentKind, SegmentLayout, SegmentRecord};

fn held(id: &str) -> mainframe_db::idle_compaction_queue::QueuedInput {
    mainframe_db::idle_compaction_queue::QueuedInput {
        delivery: Default::default(),
        uuid: id.into(),
        content: "held".into(),
        prepared_text: "held".into(),
        text_prefix: String::new(),
        images: Vec::new(),
        attachment_ids: None,
        command: None,
        skill: None,
        message: ChatMessage {
            id: id.into(),
            r#type: mainframe_types::chat::ChatMessageType::User,
            metadata: Some([("queued".into(), true.into())].into()),
            ..history()
        },
        attempt: None,
        task_results: Vec::new(),
        parked: false,
        grant_epoch: None,
        private_context: false,
        steered: false,
    }
}

/// Queues "m2", which the next turn writes, and "q9", which stays waiting.
fn hold_prompts(deps: &FakeDeps) {
    let db = mainframe_db::actor::SqliteActor::spawn(|| {
        let d = mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:"))?;
        d.connection().execute("INSERT INTO projects(id,name,path,created_at,last_opened_at) VALUES ('p1','p','/p','','')", [])?;
        d.connection().execute("INSERT INTO chats(id,project_id,adapter_id,status,created_at,updated_at) VALUES ('c1','p1','claude','active','','')", [])?;
        Ok(d)
    })
    .unwrap();
    assert!(deps.store.idle_db.set(db).is_ok());
    deps.idle_queue_put("c1", &held("m2")).unwrap();
    deps.idle_queue_put("c1", &held("q9")).unwrap();
}

fn stored_queue(deps: &FakeDeps) -> Vec<String> {
    let queue = deps.idle_queue_list("c1").unwrap();
    queue.into_iter().map(|input| input.uuid).collect()
}

/// Puts an earlier Codex segment, holding only "m0", before the chat's own session.
fn switched_from_codex(deps: &FakeDeps, transcript: &std::path::Path) {
    let earlier = Arc::new(FakeSession {
        history: vec![ChatMessage {
            id: "m0".into(),
            ..history()
        }],
        history_sources: vec![transcript.to_path_buf()],
        ..Default::default()
    });
    let natives = &deps.adapters.sessions_by_native;
    natives.lock().unwrap().insert("earlier".into(), earlier);
    deps.set_segment_store(FakeStore::with_layout(SegmentLayout {
        segments: vec![
            segment("s0", 0, "ns_x", SegmentKind::Initial),
            SegmentRecord {
                closed_at: None,
                ..segment("s1", 1, "ns_c", SegmentKind::ProviderSwitch)
            },
        ],
        natives: vec![
            native("ns_x", "codex", Some("earlier")),
            native("ns_c", "claude", Some("session")),
        ],
        ..Default::default()
    }));
}

#[tokio::test]
async fn a_refresh_leaves_the_held_prompt_queue_alone() {
    let dir = tempfile::tempdir().unwrap();
    let (deps, manager, transcript) = cold_manager(&dir).await;
    hold_prompts(&deps);
    run_a_turn(&deps, &transcript).await;

    let refreshed = manager.refresh_history_cache("c1").await.unwrap();
    assert_eq!(
        refreshed.messages.len(),
        3,
        "the waiting prompt shows, as after a restart"
    );
    assert_eq!(
        stored_queue(&deps),
        ["m2", "q9"],
        "only the real echo may acknowledge a held prompt"
    );
    assert!(manager.shared.queued_for_chat("c1").is_empty());
}

#[tokio::test]
async fn a_restart_restores_the_held_prompts_and_open_request_of_a_chat_that_switched_provider() {
    let dir = tempfile::tempdir().unwrap();
    let (deps, manager, transcript) = cold_manager(&dir).await;
    switched_from_codex(&deps, &transcript);
    hold_prompts(&deps);
    run_a_turn(&deps, &transcript).await;
    deps.set_asked_calls("c1", &["open-call".into()]).unwrap();
    let call = serde_json::from_value(
        serde_json::json!({"id":"m3","chatId":"c1","type":"assistant",
        "timestamp":"2026-11-27T00:00:00Z",
        "content":[{"type":"tool_use","id":"open-call","name":"Bash","input":{"command":"pwd"}}]}),
    )
    .unwrap();
    deps.adapters
        .history
        .lock()
        .unwrap()
        .as_mut()
        .unwrap()
        .push(call);
    let refreshed = manager.refresh_history_cache("c1").await.unwrap();
    assert_eq!(stored_queue(&deps), ["m2", "q9"]);

    let restarted = ChatManager::new(deps.clone());
    restarted.load_chat("c1").await;

    let loaded = restarted.get_messages("c1").await;
    let ids: Vec<&str> = loaded.iter().map(|m| m.id.as_str()).collect();
    assert_eq!(ids, ["m0", "segdiv-s1", "m1", "m2", "m3", "q9"]);
    assert_eq!(
        refreshed.messages,
        deps.prepare_messages_for_client("c1", &loaded, None),
        "the stored tail shows what the full load does"
    );
    let queued = restarted.get_queued_for_chat("c1");
    let queued: Vec<_> = queued
        .iter()
        .map(|row| (row.uuid.as_str(), row.pause_reason.as_deref()))
        .collect();
    assert_eq!(queued, [("q9", Some("Session ended"))]);
    assert_eq!(stored_queue(&deps), ["q9"]);
    let gate = restarted.get_pending_permission("c1").await.unwrap();
    assert_eq!(gate.tool_use_id, "open-call");
}
