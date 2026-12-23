use super::*;

fn delay(ago: Duration, took: Duration) -> Duration {
    let now = Instant::now();
    let started = now - ago;
    refresh_delay(Some(LastRefresh { started, took }), now)
}

#[test]
fn a_turn_soon_after_a_refresh_waits_out_the_interval() {
    assert_eq!(refresh_delay(None, Instant::now()), REFRESH_DELAY);
    let quick = MIN_REFRESH_INTERVAL / (2 * COST_SPACING);
    assert_eq!(
        delay(MIN_REFRESH_INTERVAL / 4, quick),
        MIN_REFRESH_INTERVAL - MIN_REFRESH_INTERVAL / 4
    );
    assert_eq!(delay(MIN_REFRESH_INTERVAL * 2, quick), REFRESH_DELAY);
}

#[test]
fn a_chat_slow_to_refresh_waits_longer_up_to_the_cap() {
    let slow = MIN_REFRESH_INTERVAL / COST_SPACING * 3;
    let spaced = delay(MIN_REFRESH_INTERVAL, slow);
    assert_eq!(spaced, slow * COST_SPACING - MIN_REFRESH_INTERVAL);
    let endless = delay(Duration::ZERO, Duration::from_secs(3600));
    assert_eq!(endless, MAX_REFRESH_INTERVAL);
}

/// A manager holding one loaded chat whose turn is running.
async fn working_chat(directory: &std::path::Path) -> (Arc<crate::AppCtx>, String) {
    use mainframe_types::chat::{NewChat, ProcessState};
    use mainframe_types::chat_patch::ChatPatch;
    let db =
        crate::Db::spawn(|| mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:")))
            .unwrap();
    let path = directory.to_string_lossy().into_owned();
    let chat_id = db
        .call(move |db| {
            let project = db.projects.create(&path, None)?;
            let chat = db.chats.create(&NewChat {
                project_id: project.id,
                adapter_id: "claude".into(),
                ..Default::default()
            })?;
            let working = ChatPatch {
                process_state: Some(Some(ProcessState::Working)),
                ..Default::default()
            };
            db.chats.update(&chat.id, &working)?;
            Ok(chat.id)
        })
        .await
        .unwrap();
    let ctx = crate::AppCtx::test_builder(db, directory.join("data"))
        .build()
        .unwrap();
    ctx.chat.chat_manager.load_chat(&chat_id).await;
    assert!(ctx.chat.chat_manager.is_chat_working(&chat_id));
    (Arc::new(ctx), chat_id)
}

#[tokio::test]
async fn a_refresh_a_new_turn_cancels_does_not_keep_the_last_ones_cost() {
    let directory = tempfile::tempdir().unwrap();
    let (ctx, chat_id) = working_chat(directory.path()).await;
    let hub = &ctx.chat.facade_hub;
    hub.attach_history_refresh(&ctx.chat.chat_manager);
    let refresher = &hub.history_refresh;
    let slow = LastRefresh {
        started: Instant::now(),
        took: Duration::from_secs(3),
    };
    refresher.last.insert(chat_id.clone(), slow);
    refresher.stale.insert(chat_id.clone(), 1);

    refresher.run(&chat_id, None).await;

    let last = refresher.last.get(&chat_id).map(|last| *last);
    let waits = refresh_delay(last, Instant::now());
    assert!(waits < MAX_REFRESH_INTERVAL / 10, "waits {waits:?}");
    ctx.chat.chat_manager.dispose();
}
