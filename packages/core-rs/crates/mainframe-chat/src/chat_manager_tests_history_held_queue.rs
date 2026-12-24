//! A history refresh and the prompts the maintenance queue still holds.
use super::*;
use super::{cold_manager, history, run_a_turn};

#[tokio::test]
async fn a_refresh_leaves_the_held_prompt_queue_alone() {
    let dir = tempfile::tempdir().unwrap();
    let (deps, manager, transcript) = cold_manager(&dir).await;
    let db = mainframe_db::actor::SqliteActor::spawn(|| {
        let d = mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:"))?;
        d.connection().execute("INSERT INTO projects(id,name,path,created_at,last_opened_at) VALUES ('p1','p','/p','','')", [])?;
        d.connection().execute("INSERT INTO chats(id,project_id,adapter_id,status,created_at,updated_at) VALUES ('c1','p1','claude','active','','')", [])?;
        Ok(d)
    })
    .unwrap();
    assert!(deps.store.idle_db.set(db).is_ok());
    let held = |id: &str| mainframe_db::idle_compaction_queue::QueuedInput {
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
            ..history()
        },
        attempt: None,
        task_results: Vec::new(),
        parked: false,
        grant_epoch: None,
        private_context: false,
    };
    // "m2" was delivered (the turn wrote it); "q9" is still waiting.
    deps.idle_queue_put("c1", &held("m2")).unwrap();
    deps.idle_queue_put("c1", &held("q9")).unwrap();
    run_a_turn(&deps, &transcript).await;

    let refreshed = manager.refresh_history_cache("c1").await.unwrap();
    assert_eq!(
        refreshed.messages.len(),
        3,
        "the waiting prompt shows, as after a restart"
    );
    let queued: Vec<_> = deps
        .idle_queue_list("c1")
        .unwrap()
        .into_iter()
        .map(|input| input.uuid)
        .collect();
    assert_eq!(
        queued,
        ["m2", "q9"],
        "only the real echo may acknowledge a held prompt"
    );
    assert!(manager.shared.queued_for_chat("c1").is_empty());
}
