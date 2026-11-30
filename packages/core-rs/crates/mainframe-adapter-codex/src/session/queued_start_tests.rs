use super::*;
use mainframe_adapter_api::adapter::InputQuiescence;
use mainframe_adapter_api::test_support::RecordingSink;
fn session() -> CodexSession {
    CodexSession::new(
        SessionOptions {
            project_path: "/tmp".into(),
            chat_id: None,
            mainframe_chat_id: "chat".into(),
            session_file_path: None,
            fork_source: None,
        },
        None,
        ResolvedPath::from_value("/usr/bin:/bin"),
        Arc::new(BackgroundTaskTracker::new()),
    )
}

#[tokio::test]
async fn stop_before_stdin_write_cancels_the_queued_start() {
    let session = session();
    let (mut client, mut writes) = JsonRpcClient::test_transport();
    client.test_enable_write_filter();
    let client = Arc::new(client);
    *session.client.lock().unwrap() = Some(client.clone());
    session.state.lock().unwrap().thread_id = Some("thread".into());
    session.config.lock().unwrap().model = Some("gpt-5.5".into());
    let paused = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let check = paused.clone();
    session.guard_queued_write(
        "queued".into(),
        Box::new(move |_| !check.load(Ordering::SeqCst)),
    );
    let start =
        session.send_message_inner("queued input".into(), Vec::new(), Some("queued".into()));
    tokio::pin!(start);
    let bytes = tokio::select! {
        result = &mut start => panic!("premature result {result:?}"),
        bytes = writes.recv() => bytes.unwrap(),
    };
    paused.store(true, Ordering::SeqCst);
    session.interrupt_inner().await.unwrap();
    assert!(!client.test_allow_write(&bytes));
    assert!(matches!(
        start.await,
        Err(AdapterError::DeliveryRejected(_))
    ));
    assert!(writes.try_recv().is_err());
}

#[tokio::test]
async fn stop_after_write_interrupts_when_turn_id_arrives() {
    let session = session();
    let (mut client, mut writes) = JsonRpcClient::test_transport();
    client.test_enable_write_filter();
    let client = Arc::new(client);
    *session.client.lock().unwrap() = Some(client.clone());
    session.state.lock().unwrap().thread_id = Some("thread".into());
    session.config.lock().unwrap().model = Some("gpt-5.5".into());
    let handlers = session.build_handlers(Arc::new(ApprovalHandler::new(Arc::new(
        RecordingSink::default(),
    ))));
    let start =
        session.send_message_inner("queued input".into(), Vec::new(), Some("queued".into()));
    tokio::pin!(start);
    tokio::select! {
        result = &mut start => panic!("premature result {result:?}"),
        bytes = writes.recv() => {
            let bytes = bytes.unwrap();
            assert!(client.test_allow_write(&bytes));
            let rpc: Value = serde_json::from_slice(&bytes).unwrap();
            assert_eq!(rpc["method"], "turn/start");
        }
    }
    let stop = session.interrupt_inner();
    tokio::pin!(stop);
    std::future::poll_fn(|cx| {
        assert!(std::future::Future::poll(stop.as_mut(), cx).is_pending());
        std::task::Poll::Ready(())
    })
    .await;
    assert!(writes.try_recv().is_err());
    (handlers.on_notification)(
        "turn/started".into(),
        json!({"threadId":"thread","turn":{"id":"new-turn"}}),
    );
    let bytes = tokio::select! {
        result = &mut stop => panic!("premature stop: {result:?}"),
        bytes = writes.recv() => bytes.unwrap(),
    };
    let rpc: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(rpc["method"], "turn/interrupt");
    assert_eq!(
        rpc["params"],
        json!({"threadId":"thread","turnId":"new-turn"})
    );
    client.test_acknowledge(rpc["id"].as_i64().unwrap());
    (handlers.on_notification)(
        "turn/completed".into(),
        json!({"threadId":"thread","turn":{"id":"new-turn","status":"interrupted","items":[]}}),
    );
    stop.await.unwrap();
}

#[tokio::test]
async fn a_child_that_turns_busy_before_the_locked_check_holds_the_queued_start() {
    let session = session();
    let (mut client, mut writes) = JsonRpcClient::test_transport();
    client.test_enable_write_filter();
    let client = Arc::new(client);
    *session.client.lock().unwrap() = Some(client.clone());
    {
        let mut state = session.state.lock().unwrap();
        state.thread_id = Some("thread".into());
        state.sub_agent_cards.insert(
            "child".into(),
            crate::session_state::SubAgentCard {
                card_id: "call_1".into(),
                title: "Helper".into(),
                open: true,
                resolved: false,
                last_message: None,
            },
        );
    }
    session.config.lock().unwrap().model = Some("gpt-5.5".into());
    let handlers = session.build_handlers(Arc::new(ApprovalHandler::new(Arc::new(
        RecordingSink::default(),
    ))));
    // The chat's guard: write only while quiet. It records whether the
    // session state was locked while it decided.
    let seen = Arc::new(std::sync::Mutex::new(Vec::new()));
    let (record, state) = (seen.clone(), session.state.clone());
    session.guard_queued_write(
        "queued".into(),
        Box::new(move |quiescence| {
            record
                .lock()
                .unwrap()
                .push((quiescence, state.try_lock().is_err()));
            quiescence == InputQuiescence::Quiet
        }),
    );
    let start =
        session.send_message_inner("queued input".into(), Vec::new(), Some("queued".into()));
    tokio::pin!(start);
    let bytes = tokio::select! {
        result = &mut start => panic!("premature result {result:?}"),
        bytes = writes.recv() => bytes.unwrap(),
    };
    // A sub-agent's turn starts after the queue released the prompt but
    // before the writer's check.
    (handlers.on_notification)(
        "turn/started".into(),
        json!({"threadId":"child","turn":{"id":"child-turn"}}),
    );
    assert!(!client.test_allow_write(&bytes));
    assert_eq!(*seen.lock().unwrap(), [(InputQuiescence::Busy, true)]);
    assert!(matches!(
        start.await,
        Err(AdapterError::DeliveryRejected(_))
    ));
    assert!(!session.state.lock().unwrap().turn_start_pending);
}

/// A stdin pipe that delivers a sub-agent's `turn/started` the moment the
/// writer offers it bytes, if the session state is free to take the event.
/// The event lands between the final check and the first byte unless the
/// check still holds the state lock.
struct RacingPipe {
    state: Arc<Mutex<crate::event_mapper::CodexSessionState>>,
    handlers: Arc<std::sync::OnceLock<crate::jsonrpc::JsonRpcHandlers>>,
    raced: Arc<std::sync::atomic::AtomicBool>,
    bytes: Arc<Mutex<Vec<u8>>>,
}

impl tokio::io::AsyncWrite for RacingPipe {
    fn poll_write(
        self: std::pin::Pin<&mut Self>,
        _: &mut std::task::Context<'_>,
        buf: &[u8],
    ) -> std::task::Poll<std::io::Result<usize>> {
        let free = self.state.try_lock().is_ok();
        if free && let Some(handlers) = self.handlers.get() {
            (handlers.on_notification)(
                "turn/started".into(),
                json!({"threadId":"child","turn":{"id":"child-turn"}}),
            );
            self.raced.store(true, Ordering::SeqCst);
        }
        self.bytes.lock().unwrap().extend_from_slice(buf);
        std::task::Poll::Ready(Ok(buf.len()))
    }
    fn poll_flush(
        self: std::pin::Pin<&mut Self>,
        _: &mut std::task::Context<'_>,
    ) -> std::task::Poll<std::io::Result<()>> {
        std::task::Poll::Ready(Ok(()))
    }
    fn poll_shutdown(
        self: std::pin::Pin<&mut Self>,
        _: &mut std::task::Context<'_>,
    ) -> std::task::Poll<std::io::Result<()>> {
        std::task::Poll::Ready(Ok(()))
    }
}

#[tokio::test]
async fn no_child_event_lands_between_the_final_check_and_the_first_byte() {
    let session = session();
    let pipe = RacingPipe {
        state: session.state.clone(),
        handlers: Default::default(),
        raced: Default::default(),
        bytes: Default::default(),
    };
    let (handlers, raced, bytes) = (
        pipe.handlers.clone(),
        pipe.raced.clone(),
        pipe.bytes.clone(),
    );
    let client = Arc::new(JsonRpcClient::test_piped(pipe));
    *session.client.lock().unwrap() = Some(client.clone());
    {
        let mut state = session.state.lock().unwrap();
        state.thread_id = Some("thread".into());
        state.sub_agent_cards.insert(
            "child".into(),
            crate::session_state::SubAgentCard {
                card_id: "call_1".into(),
                title: "Helper".into(),
                open: true,
                resolved: false,
                last_message: None,
            },
        );
    }
    session.config.lock().unwrap().model = Some("gpt-5.5".into());
    let built = session.build_handlers(Arc::new(ApprovalHandler::new(Arc::new(
        RecordingSink::default(),
    ))));
    assert!(handlers.set(built).is_ok());
    let commits = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    struct QuietOnly(Arc<std::sync::atomic::AtomicUsize>);
    impl mainframe_adapter_api::adapter::QueuedWriteGuard for QuietOnly {
        fn admit(
            &mut self,
            quiescence: InputQuiescence,
            write: &mut dyn FnMut() -> mainframe_adapter_api::adapter::FirstWrite,
        ) {
            if quiescence == InputQuiescence::Quiet {
                write();
            }
        }
        fn committed(&mut self) {
            self.0.fetch_add(1, Ordering::SeqCst);
        }
    }
    session.guard_queued_write("queued".into(), Box::new(QuietOnly(commits.clone())));
    let start =
        session.send_message_inner("queued input".into(), Vec::new(), Some("queued".into()));
    tokio::pin!(start);
    let id = tokio::time::timeout(Duration::from_secs(2), async {
        loop {
            tokio::select! {
                result = &mut start => panic!("premature result {result:?}"),
                () = tokio::task::yield_now() => {}
            }
            if commits.load(Ordering::SeqCst) == 1 {
                let line = bytes.lock().unwrap().clone();
                let rpc: Value = serde_json::from_slice(&line).unwrap();
                assert_eq!(rpc["method"], "turn/start");
                return rpc["id"].as_i64().unwrap();
            }
        }
    })
    .await
    .expect("the queued turn/start was never written");
    assert!(
        !raced.load(Ordering::SeqCst),
        "a child turn was reported after the check passed and before the first byte"
    );
    assert!(id > 0);
    assert!(session.state.lock().unwrap().turn_start_pending);
}
