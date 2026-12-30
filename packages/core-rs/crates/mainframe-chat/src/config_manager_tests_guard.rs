use super::*;

#[tokio::test]
async fn checked_config_reads_current_state_after_acquiring_the_write_lock() {
    let cell = cell_with(Arc::new(FakeSession::spawned()));
    cell.lock().unwrap().chat.adapter_id = "codex".into();
    let manager = Arc::new(Harness::new(Setup::new(cell.clone())));
    let lock = manager.lock_changes("c1").await;
    let task_manager = manager.clone();
    let task = tokio::spawn(async move {
        task_manager
            .update_checked(
                "c1",
                ConfigUpdate {
                    permission_mode: Some(ExecutionMode::Auto),
                    ..Default::default()
                },
                &|chat| {
                    if chat.adapter_id == "codex" {
                        Ok(())
                    } else {
                        Err(ConfigError::Refused("Provider changed".into()))
                    }
                },
            )
            .await
    });
    tokio::task::yield_now().await;
    assert!(!task.is_finished());
    cell.lock().unwrap().chat.adapter_id = "claude".into();
    drop(lock);
    assert!(matches!(task.await.unwrap(), Err(ConfigError::Refused(_))));
    assert!(manager.updates().is_empty());
    assert_ne!(
        cell.lock().unwrap().chat.permission_mode,
        Some(ExecutionMode::Auto)
    );
}

#[tokio::test]
async fn checked_config_refuses_registered_sends_and_running_turns() {
    let cell = cell_with(Arc::new(FakeSession::spawned()));
    let manager = Harness::new(Setup::new(cell.clone()));
    let send = manager.lifecycle.begin_send("c1").await;
    let changes = || ConfigUpdate {
        model: Some("new".into()),
        ..Default::default()
    };
    let result = manager.update_checked("c1", changes(), &|_| Ok(())).await;
    assert!(matches!(result, Err(ConfigError::ChatBusy)));
    drop(send);
    cell.lock().unwrap().chat.process_state =
        Some(Some(mainframe_types::chat::ProcessState::Working));
    let result = manager.update_checked("c1", changes(), &|_| Ok(())).await;
    assert!(matches!(result, Err(ConfigError::ChatBusy)));
    assert!(manager.updates().is_empty());
}

#[tokio::test]
async fn checked_config_defers_respawn_and_releases_sends() {
    let session = Arc::new(FakeSession::spawned());
    let cell = cell_with(session.clone());
    let manager = Harness::new(Setup::new(cell.clone()));
    let changes = ConfigUpdate {
        model: Some("cliproxy/gpt-5.6-sol".into()),
        ..Default::default()
    };
    tokio::time::timeout(
        std::time::Duration::from_secs(1),
        manager.update_checked("c1", changes, &|_| Ok(())),
    )
    .await
    .unwrap()
    .unwrap();
    assert_eq!(
        cell.lock().unwrap().chat.model.as_deref(),
        Some("cliproxy/gpt-5.6-sol")
    );
    assert_eq!(manager.starts(), 0);
    assert_eq!(session.kills(), 1);
    let _send = tokio::time::timeout(
        std::time::Duration::from_secs(1),
        manager.lifecycle.begin_send("c1"),
    )
    .await
    .unwrap();
}

#[tokio::test]
async fn proxy_window_change_preserves_a_running_turn_and_registered_send() {
    let session = Arc::new(proxy_session());
    let mut chat = proxy_chat();
    chat.process_state = Some(Some(mainframe_types::chat::ProcessState::Working));
    let cell = cell_with_chat(chat, session.clone());
    let manager = Harness::new(Setup::new(cell.clone()));
    let switch =
        || manager.update_chat_config("c1", None, Some("cliproxy/gpt-6.2-sol".into()), None, None);

    let result = switch().await;
    assert_eq!(session.kills(), 0);
    assert_eq!(
        result.unwrap_err().to_string(),
        "Wait for the current turn to finish or interrupt it"
    );

    cell.lock().unwrap().chat.process_state = None;
    let _send = manager.lifecycle.begin_send("c1").await;
    assert!(switch().await.is_err());
    assert_eq!(session.kills(), 0);
    assert_eq!(manager.starts(), 0);
    assert!(manager.updates().is_empty());
    let active = cell.lock().unwrap();
    assert_eq!(active.chat.model.as_deref(), Some("cliproxy/gpt-5.6-sol"));
    assert!(Arc::ptr_eq(
        active.session.as_ref().unwrap(),
        &(session as Arc<dyn AdapterSession>)
    ));
}

fn paused_queue(cell: Arc<Mutex<ActiveChat>>) -> Harness {
    let manager = Harness::new(Setup::new(cell));
    let queued = mainframe_types::chat::QueuedMessageRef {
        message_id: "m1".into(),
        chat_id: "c1".into(),
        uuid: "u1".into(),
        content: "later".into(),
        timestamp: String::new(),
        attachment_ids: None,
        steered: None,
        attempt: None,
        delivery: None,
        pause_reason: None,
        held_by_work: None,
    };
    manager.shared.queued_refs.lock().unwrap().push(queued);
    manager.shared.pause_maintenance_queue("c1", "Stopped");
    manager
}

#[tokio::test]
async fn paused_queue_allows_an_idle_model_save_without_starting_a_session() {
    let cell = Arc::new(Mutex::new(ActiveChat::new(test_chat("c1"), None)));
    let manager = paused_queue(cell.clone());
    let queued = manager.shared.queued_for_chat("c1");
    let model = "cliproxy/gpt-5.6-sol";
    let switch = || manager.update_chat_config("c1", None, Some(model.into()), None, None);

    let changes = ConfigUpdate {
        model: Some(model.into()),
        ..Default::default()
    };
    let checked = manager.update_checked("c1", changes, &|_| Ok(())).await;
    assert!(matches!(checked, Err(ConfigError::ChatBusy)));
    let send = manager.lifecycle.begin_send("c1").await;
    assert!(switch().await.is_err());
    assert!(manager.updates().is_empty());
    drop(send);

    switch().await.unwrap();
    assert_eq!(manager.updates()[0].model.as_deref(), Some(model));
    assert_eq!(cell.lock().unwrap().chat.model.as_deref(), Some(model));
    assert_eq!(manager.shared.queued_for_chat("c1"), queued);
    assert_eq!(manager.starts(), 0);
}

#[tokio::test]
async fn paused_queue_blocks_a_restart_even_if_the_session_finishes_starting_during_the_edit() {
    let cell = Arc::new(Mutex::new(ActiveChat::new(test_chat("c1"), None)));
    let manager = paused_queue(cell.clone());
    let start = manager.lifecycle.claim_start("c1").await;
    let mut switch = std::pin::pin!(manager.update_chat_config(
        "c1",
        None,
        Some("cliproxy/gpt-5.6-sol".into()),
        None,
        None,
    ));
    std::future::poll_fn(|cx| {
        assert!(switch.as_mut().poll(cx).is_pending());
        std::task::Poll::Ready(())
    })
    .await;
    let session = Arc::new(FakeSession::spawned());
    cell.lock().unwrap().session = Some(session.clone());
    drop(start);

    assert_eq!(
        switch.await.unwrap_err().to_string(),
        "Send or cancel queued messages before switching models"
    );
    assert_eq!(session.kills(), 0);
    assert_eq!(manager.starts(), 0);
    assert!(manager.updates().is_empty());
}

fn proxy_chat() -> Chat {
    let mut chat = test_chat("c1");
    chat.model = Some("cliproxy/gpt-5.6-sol".into());
    chat
}

fn proxy_session() -> FakeSession {
    FakeSession {
        model_requires_restart: true,
        ..FakeSession::spawned()
    }
}

async fn change_proxy_window(manager: &Harness, checked: bool) -> Result<(), ConfigError> {
    let model = Some("cliproxy/gpt-6.2-sol".into());
    let permission_mode = Some(ExecutionMode::AcceptEdits);
    if checked {
        let changes = ConfigUpdate {
            model,
            permission_mode,
            ..Default::default()
        };
        manager.update_checked("c1", changes, &|_| Ok(())).await
    } else {
        manager
            .update_chat_config("c1", None, model, permission_mode, None)
            .await
    }
}

#[tokio::test]
async fn proxy_window_change_preserves_live_temporary_context() {
    for (case, checked, starting, inherited) in [
        ("ordinary", false, false, false),
        ("checked", true, false, false),
        ("finishing start", false, true, false),
        ("inherited proxy", false, true, true),
    ] {
        let mut session = proxy_session();
        let mut chat = proxy_chat();
        if inherited {
            session.effort.model = chat.model.take();
        }
        let session = Arc::new(session);
        chat.temporary = true;
        let cell = Arc::new(Mutex::new(ActiveChat::new(chat.clone(), None)));
        let manager = Harness::new(Setup::new(cell.clone()));
        let mut switch = std::pin::pin!(change_proxy_window(&manager, checked));
        let start = manager.lifecycle.claim_start("c1").await;
        if starting {
            std::future::poll_fn(|cx| {
                assert!(switch.as_mut().poll(cx).is_pending());
                std::task::Poll::Ready(())
            })
            .await;
        }
        chat.vendor_session_ephemeral = true;
        chat.vendor_session_id = Some("live".into());
        *cell.lock().unwrap() = ActiveChat::new(chat.clone(), Some(session.clone()));
        drop(start);
        let result = switch.await;
        assert_eq!(session.kills(), 0, "{case}");
        assert_eq!(manager.starts(), 0, "{case}");
        assert!(manager.updates().is_empty(), "{case}");
        let active = cell.lock().unwrap();
        assert_eq!(active.chat, chat, "{case}");
        assert!(Arc::ptr_eq(
            active.session.as_ref().unwrap(),
            &(session as Arc<dyn AdapterSession>)
        ));
        assert!(
            matches!(result, Err(ConfigError::Refused(msg)) if msg.contains("new session")),
            "{case}"
        );
    }
}

#[tokio::test]
async fn proxy_window_change_can_restart_an_empty_or_persistent_session() {
    for (case, temporary, ephemeral, id) in [
        ("before first prompt", true, true, None),
        ("temporary with persistence", true, false, Some("saved")),
        ("regular", false, false, Some("saved")),
    ] {
        let mut chat = proxy_chat();
        chat.temporary = temporary;
        chat.vendor_session_ephemeral = ephemeral;
        chat.vendor_session_id = id.map(String::from);
        let session = Arc::new(proxy_session());
        let cell = cell_with_chat(chat, session.clone());
        let manager = Harness::new(Setup::new(cell.clone()));
        change_proxy_window(&manager, false).await.unwrap();

        assert_eq!(session.kills(), 1, "{case}");
        assert_eq!(manager.starts(), 1, "{case}");
        let active = cell.lock().unwrap();
        assert_eq!(
            active.chat.model.as_deref(),
            Some("cliproxy/gpt-6.2-sol"),
            "{case}"
        );
        assert_eq!(active.chat.vendor_session_id.as_deref(), id, "{case}");
        assert_eq!(active.chat.context_lost_at, None, "{case}");
    }
}
