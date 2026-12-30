use super::*;
use crate::chat_manager::prompt_submit::tests::prompt;
use crate::test_support::FakeDeps;
use crate::test_support_chat::test_chat;
use mainframe_adapter_api::test_support::FakeSession;

async fn send(manager: &ChatManager, route: PromptRoute, read_only: bool) -> Result<(), SendError> {
    let mut submission = prompt("Why?", route, None);
    submission.read_only = read_only;
    manager.submit_prompt("c", submission).await.map(drop)
}

/// The session the chat starts next.
fn next_session(deps: &FakeDeps) -> Arc<FakeSession> {
    let session = Arc::new(FakeSession {
        spawn_ok: true,
        ..FakeSession::default()
    });
    deps.set_session_to_return(session.clone());
    session
}

#[tokio::test]
async fn a_read_only_question_has_a_process_of_its_own_that_no_other_prompt_joins() {
    let mut chat = test_chat("c");
    chat.permission_mode = Some(mainframe_types::settings::ExecutionMode::Yolo);
    let deps = FakeDeps::with_chats(vec![chat]);
    let manager = ChatManager::new(deps.clone());
    let started_read_only = |session: &FakeSession| {
        let options = session.spawn_options.lock_recover().clone();
        options.map(|options| options.read_only)
    };
    let finish = || {
        let cell = manager.get_active("c").unwrap();
        cell.lock_recover().chat.process_state = Some(Some(ProcessState::Idle));
    };

    let writes = next_session(&deps);
    send(&manager, PromptRoute::Hold, false).await.unwrap();
    assert_eq!(started_read_only(&writes), Some(false));
    let refused = send(&manager, PromptRoute::Hold, true).await;
    assert!(matches!(refused, Err(SendError::NotIdle)), "{refused:?}");
    finish();

    let reads = next_session(&deps);
    send(&manager, PromptRoute::Hold, true).await.unwrap();
    assert!(
        !writes.is_spawned() || writes.kill_count.load(std::sync::atomic::Ordering::SeqCst) == 1
    );
    assert_eq!(started_read_only(&reads), Some(true));
    for route in [
        PromptRoute::Hold,
        PromptRoute::Steer,
        PromptRoute::SteerOnly,
    ] {
        let refused = send(&manager, route, false).await;
        assert!(matches!(refused, Err(SendError::NotIdle)), "{route:?}");
    }
    finish();

    let writes = next_session(&deps);
    send(&manager, PromptRoute::Hold, false).await.unwrap();
    assert_eq!(started_read_only(&writes), Some(false));
}
