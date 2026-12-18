use super::*;
#[tokio::test]
async fn stop_background_task_returns_unavailable_when_stdin_destroyed() {
    let s = session();
    s.set_child_for_test(dummy_child());
    let (tx, rx) = StdinTx::channel(8);
    drop(rx); // receiver gone => tx.is_closed() == destroyed
    s.set_stdin_for_test(Some(tx));
    let r = s.stop_background_task("task-2".to_string()).await;
    assert!(matches!(r, Err(AdapterError::NotSpawned(_))), "{r:?}");
}

#[tokio::test]
async fn stop_background_task_error_on_error_envelope() {
    for nested in [false, true] {
        let s = session();
        let mut rx = spawned_with_stdin(&s);
        let s2 = s.clone();
        let pending =
            tokio::spawn(async move { s2.stop_background_task("task-4b".to_string()).await });
        let bytes = tokio::time::timeout(Duration::from_secs(10), rx.recv())
            .await
            .unwrap()
            .unwrap();
        let payload = serde_json::from_slice::<Value>(&bytes).unwrap();
        let request_id = payload["request_id"].as_str().unwrap();
        let reply = if nested {
            let response = json!({ "error": "no such task" });
            json!({ "request_id": request_id, "subtype": "error", "response": response })
        } else {
            json!({ "request_id": request_id, "subtype": "error", "error": "no such task" })
        };
        s.control.resolve(request_id, Some(reply));
        assert_eq!(
            pending.await.unwrap().unwrap_err().to_string(),
            "stop_task failed: no such task"
        );
    }
}

#[tokio::test(start_paused = true)]
async fn kill_resolves_only_after_child_emits_close() {
    let s = session();
    let (child, ctrl) = test_child();
    s.set_child_for_test(child);
    let s2 = s.clone();
    let mut fut = Box::pin(async move { s2.kill().await });

    tokio::select! {
        biased;
        _ = &mut fut => panic!("kill resolved before close"),
        () = tokio::time::advance(Duration::from_millis(2999)) => {}
    }
    assert!(ctrl.signals.lock().unwrap().contains(&Signal::Term));

    ctrl.trigger_close();
    tokio::time::timeout(Duration::from_secs(1), fut)
        .await
        .expect("kill resolves after close")
        .unwrap();
    assert!(s.state().child.is_none());
}

#[tokio::test]
async fn stop_background_task_returns_unavailable_when_no_stdin() {
    let s = session();
    s.set_child_for_test(dummy_child());
    let r = s.stop_background_task("task-1".to_string()).await;
    assert!(matches!(r, Err(AdapterError::NotSpawned(_))), "{r:?}");
}

#[tokio::test]
async fn stop_background_task_ok_on_success_envelope() {
    let s = session();
    let mut rx = spawned_with_stdin(&s);
    let s2 = s.clone();
    let pending = tokio::spawn(async move { s2.stop_background_task("task-4".to_string()).await });
    let bytes = tokio::time::timeout(Duration::from_secs(10), rx.recv())
        .await
        .unwrap()
        .unwrap();
    let payload = serde_json::from_slice::<Value>(&bytes).unwrap();
    let request_id = payload["request_id"].as_str().unwrap();
    assert!(s.control.resolve(
        request_id,
        Some(json!({ "request_id": request_id, "subtype": "success", "response": {} }))
    ));
    pending.await.unwrap().unwrap();
}

#[tokio::test(start_paused = true)]
async fn kill_falls_back_to_sigkill_after_3s() {
    let s = session();
    let (child, ctrl) = test_child();
    s.set_child_for_test(child);
    let s2 = s.clone();
    let handle = tokio::spawn(async move { s2.kill().await });
    tokio::task::yield_now().await;
    tokio::time::advance(Duration::from_millis(3000)).await;
    tokio::task::yield_now().await;
    assert!(!handle.is_finished());
    assert_eq!(
        *ctrl.signals.lock().unwrap(),
        vec![Signal::Term, Signal::Kill]
    );
    ctrl.trigger_close();
    handle.await.unwrap().unwrap();
}

#[tokio::test(start_paused = true)]
async fn kill_fails_and_keeps_the_child_when_it_never_exits() {
    let s = session();
    let (child, ctrl) = test_child();
    s.set_child_for_test(child);
    let s2 = s.clone();
    let handle = tokio::spawn(async move { s2.kill().await });
    tokio::time::advance(Duration::from_millis(5001)).await;

    let error = handle
        .await
        .unwrap()
        .expect_err("an unconfirmed exit is a failure");
    assert!(matches!(error, AdapterError::Timeout(_)), "{error:?}");
    assert_eq!(
        *ctrl.signals.lock().unwrap(),
        vec![Signal::Term, Signal::Kill]
    );
    assert!(s.state().child.is_some(), "the live child keeps its handle");
}

#[tokio::test(start_paused = true)]
async fn stop_background_task_times_out_after_5s() {
    let s = session();
    let mut _rx = spawned_with_stdin(&s);
    let s2 = s.clone();
    let handle = tokio::spawn(async move { s2.stop_background_task("task-3".to_string()).await });
    tokio::task::yield_now().await;
    tokio::time::advance(Duration::from_millis(5001)).await;
    let r = handle.await.unwrap().unwrap_err();
    assert_eq!(r.to_string(), "stop_task failed: timeout");
}

#[tokio::test]
async fn stop_background_task_writes_stop_task_control_request() {
    let s = session();
    let mut rx = spawned_with_stdin(&s);
    let s2 = s.clone();
    let pending = tokio::spawn(async move { s2.stop_background_task("task-5".to_string()).await });
    let bytes = tokio::time::timeout(Duration::from_secs(10), rx.recv())
        .await
        .unwrap()
        .unwrap();
    let payload = serde_json::from_slice::<Value>(&bytes).unwrap();
    assert_eq!(payload["type"], "control_request");
    assert_eq!(payload["request"]["subtype"], "stop_task");
    assert_eq!(payload["request"]["task_id"], "task-5");
    let request_id = payload["request_id"].as_str().unwrap();
    s.control.resolve(
        request_id,
        Some(json!({ "request_id": request_id, "subtype": "success", "response": {} })),
    );
    pending.await.unwrap().unwrap();
}

#[tokio::test]
async fn a_message_the_full_stdin_queue_cannot_take_is_an_error() {
    let s = session();
    s.set_child_for_test(dummy_child());
    let (tx, _queue) = StdinTx::channel(1);
    tx.try_write(b"backlog\n".to_vec()).unwrap();
    s.set_stdin_for_test(Some(tx));

    let error = s
        .send_message("next".to_string(), Vec::new(), None)
        .await
        .unwrap_err();

    assert_eq!(
        error.to_string(),
        format!("Session {} stdin queue is full", s.id)
    );
}

#[cfg(test)]
#[path = "session_tests_lifecycle_tests_interrupt.rs"]
mod tests_interrupt;
