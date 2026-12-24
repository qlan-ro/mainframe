use super::*;
use mainframe_types::adapter::InterruptOutcome;

/// A session whose turn `pending` runs on an app-server played by `script`.
#[cfg(unix)]
fn fake_app_server(script: &str) -> (CodexSession, Arc<Drawn>, Arc<JsonRpcClient>) {
    let (session, sink, handlers) = setup();
    start(&handlers, "pending");
    let child = tokio::process::Command::new("/bin/sh")
        .process_group(0)
        .kill_on_drop(true)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .args(["-c", script])
        .spawn()
        .unwrap();
    let client = Arc::new(JsonRpcClient::new(child, handlers));
    *session.client.lock().unwrap() = Some(client.clone());
    (session, sink, client)
}

#[cfg(unix)]
async fn assert_exits_within(
    ms: u64,
    session: &CodexSession,
    sink: &Drawn,
    client: &JsonRpcClient,
) {
    tokio::time::timeout(Duration::from_millis(ms), client.closed())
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
async fn unacknowledged_interrupt_closes_the_process_and_clears_the_turn() {
    let (session, sink, client) = fake_app_server("read request; sleep 60");
    let outcome = session.interrupt_inner().await.unwrap();
    assert_eq!(outcome, InterruptOutcome::ForceStopped);
    assert_exits_within(100, &session, &sink, &client).await;
}

#[cfg(unix)]
#[tokio::test]
async fn spontaneous_process_exit_clears_the_active_turn() {
    let (session, sink, client) = fake_app_server("exit 23");
    assert_exits_within(3_000, &session, &sink, &client).await;
}

async fn stopped(stop: impl Future<Output = Result<InterruptOutcome, AdapterError>>) {
    let outcome = tokio::time::timeout(Duration::from_secs(2), stop).await;
    assert_eq!(outcome.unwrap().unwrap(), InterruptOutcome::Stopped);
}

#[cfg(unix)]
const NOT_ACTIVE: &str =
    r#"printf '%s\n' '{"id":1,"error":{"code":-32602,"message":"no active turn to interrupt"}}'; "#;

#[cfg(unix)]
#[tokio::test]
async fn a_completed_turn_survives_a_hung_or_rejected_interrupt_rpc() {
    let answer = |phase: &str| json!({"id":"late-answer","type":"agentMessage","phase":phase,"text":"answer"});
    let late = json!({"method":"item/completed","params":{
        "threadId":"parent","turnId":"pending","item":answer("commentary")}});
    let done = json!({"method":"turn/completed","params":{"threadId":"parent","turn":{
        "id":"pending","status":"completed","durationMs":250,"items":[answer("final_answer")]}}});
    for reply in ["", &format!("{NOT_ACTIVE} sleep 0.1;")] {
        let script = format!(
            "read request; printf '%s\\n' '{late}'; {reply} printf '%s\\n' '{done}'; sleep 60"
        );
        let (session, sink, client) = fake_app_server(&script);
        stopped(session.interrupt_inner()).await;
        {
            let updates = sink.updates.lock().unwrap();
            let is_final = |update: &PresentationUpdate| {
                update.source_message_ids.as_deref() == Some(&["late-answer".into()])
                    && update.presentation.final_eligible
            };
            assert!(updates.iter().any(is_final), "{reply}");
            let last = &updates.last().unwrap().presentation;
            assert_eq!(last.state, PresentationState::Completed, "{reply}");
            assert_eq!(last.timing.as_ref().unwrap().duration_ms, Some(250));
        }
        assert!(!client.is_closing(), "{reply}");
        session.kill().await.unwrap();
    }
}

#[cfg(unix)]
#[tokio::test]
async fn no_active_turn_reply_settles_the_turn_without_closing_the_process() {
    let delta = json!({"method":"item/agentMessage/delta","params":{
        "threadId":"parent","turnId":"pending","itemId":"partial","delta":"Keep this text"}});
    let script = format!("read request; printf '%s\\n' '{delta}'; {NOT_ACTIVE} sleep 60");
    let (session, sink, client) = fake_app_server(&script);
    stopped(session.interrupt_inner()).await;
    assert_eq!(sink.messages.lock().unwrap().len(), 2);
    assert!(
        !sink
            .events
            .lock()
            .unwrap()
            .iter()
            .any(|event| event == "Invalid")
    );
    let again = session.interrupt_inner().await.unwrap();
    assert_eq!(again, InterruptOutcome::NothingToStop);
    assert!(!client.is_closing());
    session.kill().await.unwrap();
}

#[tokio::test]
async fn late_stop_leaves_the_next_turn_running() {
    let (session, client, mut lines) = connected();
    session.state.lock().unwrap().thread_id = Some("parent".into());
    let handlers = handlers(&session);
    start(&handlers, "old");
    let stop = session.interrupt_inner();
    tokio::pin!(stop);
    next_line(stop.as_mut(), &mut lines).await;
    complete(&handlers, "old");
    start(&handlers, "next");
    stopped(stop).await;
    assert!(!client.is_closing());
    let state = session.state.lock().unwrap();
    assert_eq!(state.current_turn_id.as_deref(), Some("next"));
}

#[tokio::test]
async fn stop_ends_a_busy_helper_with_or_without_a_running_turn() {
    for turn_runs in [true, false] {
        let (session, client, mut lines) = connected();
        session.state.lock().unwrap().thread_id = Some("parent".into());
        open_child_card(&session);
        let handlers = handlers(&session);
        if turn_runs {
            start(&handlers, "pending");
        }
        let helper = json!({"threadId":"child","turn":{"id":"helper-turn"}});
        notify(&handlers, "turn/started", helper);
        let stop = session.interrupt_inner();
        tokio::pin!(stop);
        if turn_runs {
            let (_, rpc) = next_line(stop.as_mut(), &mut lines).await;
            assert_eq!(rpc["params"]["threadId"], "parent");
            complete(&handlers, "pending");
        }
        let (_, rpc) = next_line(stop.as_mut(), &mut lines).await;
        assert_eq!(rpc["method"], "turn/interrupt");
        assert_eq!(rpc["params"], json!({"threadId":"child","turnId":""}));
        client.test_acknowledge(rpc["id"].as_i64().unwrap());
        let ended = json!({"id":"helper-turn","status":"interrupted","items":[]});
        let ended = json!({"threadId":"child","turn":ended});
        notify(&handlers, "turn/completed", ended);
        stopped(stop).await;
    }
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
    notify(&handlers, "thread/updated", json!({"threadId": "parent"}));
    assert!(!session.silent_for(now, 600_000));
    for (method, status, silent) in [
        ("item/started", "inProgress", false),
        ("item/completed", "completed", true),
    ] {
        let item = json!({"id":"command","type":"commandExecution","command":"sleep 1200",
            "cwd":"/tmp","status":status,"commandActions":[]});
        let params = json!({"threadId":"parent","turnId":"pending","item":item});
        notify(&handlers, method, params);
        assert_eq!(session.silent_for(now + 610_000, 600_000), silent);
    }
}
