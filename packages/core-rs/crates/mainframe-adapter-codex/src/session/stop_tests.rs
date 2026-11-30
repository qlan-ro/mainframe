use super::*;

#[cfg(unix)]
async fn fake_app_server(script: &str) -> (CodexSession, Arc<RecordingSink>, Arc<JsonRpcClient>) {
    use std::process::Stdio;

    let (session, sink, handlers) = setup();
    start(&handlers, "pending");
    let child = tokio::process::Command::new("/bin/sh")
        .process_group(0)
        .kill_on_drop(true)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .args(["-c", script])
        .spawn()
        .unwrap();
    let client = Arc::new(JsonRpcClient::new(child, handlers));
    *session.client.lock().unwrap() = Some(client.clone());
    (session, sink, client)
}

#[cfg(unix)]
#[tokio::test]
async fn unacknowledged_interrupt_closes_the_process_and_clears_the_turn() {
    let (session, sink, client) = fake_app_server("read request; sleep 60").await;
    assert_eq!(
        session.interrupt_inner().await.unwrap(),
        mainframe_types::adapter::InterruptOutcome::ForceStopped
    );
    tokio::time::timeout(Duration::from_millis(100), client.closed())
        .await
        .unwrap();
    assert!(!session.is_spawned());
    assert!(session.state.lock().unwrap().current_turn_id.is_none());
    assert!(
        sink.events
            .lock()
            .unwrap()
            .iter()
            .any(|event| event == "exit")
    );
}

#[cfg(unix)]
#[tokio::test]
async fn completed_turn_survives_a_hung_interrupt_rpc() {
    assert_completed_turn_keeps_process("").await;
}

#[cfg(unix)]
#[tokio::test]
async fn completed_turn_survives_a_rejected_interrupt_rpc() {
    assert_completed_turn_keeps_process(
        r#"printf '%s\n' '{"id":1,"error":{"code":-32602,"message":"no active turn to interrupt"}}'; sleep 0.1;"#,
    )
    .await;
}

#[cfg(unix)]
#[tokio::test]
async fn no_active_turn_reply_settles_the_turn_without_closing_the_process() {
    let (session, sink, client) = fake_app_server(
        r#"read request
        printf '%s\n' '{"method":"item/agentMessage/delta","params":{"threadId":"parent","turnId":"pending","itemId":"partial","delta":"Keep this text"}}'
        printf '%s\n' '{"id":1,"error":{"code":-32602,"message":"no active turn to interrupt"}}'; sleep 60"#,
    ).await;
    use mainframe_types::adapter::InterruptOutcome;
    let outcome = tokio::time::timeout(Duration::from_secs(2), session.interrupt_inner())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(outcome, InterruptOutcome::Stopped);
    assert_eq!(sink.messages.lock().unwrap().len(), 2);
    assert!(
        !sink
            .events
            .lock()
            .unwrap()
            .iter()
            .any(|event| event == "Invalid")
    );
    assert_eq!(
        session.interrupt_inner().await.unwrap(),
        InterruptOutcome::NothingToStop
    );
    assert!(!client.is_closing());
    session.kill().await.unwrap();
}

#[tokio::test]
async fn late_stop_leaves_the_next_turn_running() {
    use mainframe_types::adapter::InterruptOutcome;
    let (session, _sink, handlers) = setup();
    start(&handlers, "old");
    let (client, mut writes) = JsonRpcClient::test_transport();
    let client = Arc::new(client);
    *session.client.lock().unwrap() = Some(client.clone());
    let stop = session.interrupt_inner();
    tokio::pin!(stop);
    tokio::select! {
        result = &mut stop => panic!("premature stop: {result:?}"),
        request = writes.recv() => assert!(request.is_some()),
    }
    complete(&handlers, "old");
    start(&handlers, "next");
    let outcome = tokio::time::timeout(Duration::from_secs(2), stop)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(outcome, InterruptOutcome::Stopped);
    assert!(!client.is_closing());
    assert_eq!(
        session.state.lock().unwrap().current_turn_id.as_deref(),
        Some("next")
    );
}

#[cfg(unix)]
async fn assert_completed_turn_keeps_process(response: &str) {
    let script = format!(
        r#"read request
        printf '%s\n' '{{"method":"item/completed","params":{{"threadId":"parent","turnId":"pending","item":{{"id":"late-answer","type":"agentMessage","phase":"commentary","text":"answer"}}}}}}'
        {response}
        printf '%s\n' '{{"method":"turn/completed","params":{{"threadId":"parent","turn":{{"id":"pending","status":"completed","durationMs":250,"items":[{{"id":"late-answer","type":"agentMessage","phase":"final_answer","text":"answer"}}]}}}}}}'
        sleep 60"#
    );
    let (session, sink, client) = fake_app_server(&script).await;
    let result = tokio::time::timeout(Duration::from_secs(2), session.interrupt_inner())
        .await
        .unwrap()
        .unwrap();
    assert_eq!(result, mainframe_types::adapter::InterruptOutcome::Stopped);
    {
        let updates = sink.updates.lock().unwrap();
        assert!(
            updates
                .iter()
                .any(|update| update.source_message_ids.as_deref()
                    == Some(&["late-answer".into()])
                    && update.presentation.final_eligible)
        );
        let presentation = &updates.last().unwrap().presentation;
        assert_eq!(presentation.state, PresentationState::Completed);
        assert_eq!(presentation.timing.as_ref().unwrap().duration_ms, Some(250));
    }
    assert!(!client.is_closing());
    session.kill().await.unwrap();
}

#[cfg(unix)]
#[tokio::test]
async fn spontaneous_process_exit_clears_the_active_turn() {
    let (session, sink, client) = fake_app_server("exit 23").await;
    tokio::time::timeout(Duration::from_secs(3), client.closed())
        .await
        .unwrap();
    assert!(session.state.lock().unwrap().current_turn_id.is_none());
    assert!(
        sink.events
            .lock()
            .unwrap()
            .iter()
            .any(|event| event == "exit")
    );
}

#[test]
fn stall_health_exempts_a_silent_command_until_completion() {
    let (session, _sink, handlers) = setup();
    start(&handlers, "pending");
    let now = mainframe_types::time::now_ms();
    assert!(!session.silent_for(now, 600_000));
    assert!(session.silent_for(now + 600_001, 600_000));
    session.state.lock().unwrap().last_provider_activity_ms = 0;
    session.last_activity_ms.store(0, Ordering::SeqCst);
    assert!(session.silent_for(now, 600_000));
    (handlers.on_notification)("thread/updated".into(), json!({"threadId": "parent"}));
    assert!(!session.silent_for(now, 600_000));
    for (method, status, expected) in [
        ("item/started", "inProgress", false),
        ("item/completed", "completed", true),
    ] {
        (handlers.on_notification)(
            method.into(),
            json!({"threadId":"parent","turnId":"pending","item":{
                "id":"command","type":"commandExecution","command":"sleep 1200",
                "cwd":"/tmp","status":status,"commandActions":[]
            }}),
        );
        assert_eq!(session.silent_for(now + 610_000, 600_000), expected);
    }
}
