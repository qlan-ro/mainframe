use super::test_support::{connected, handlers, next_line, open_child_card};
use super::*;
use InputQuiescence::{Busy, Quiet};
use mainframe_adapter_api::adapter::{FirstWrite, InputQuiescence, QueuedWriteGuard};
use std::sync::atomic::{AtomicBool, AtomicUsize};

async fn send_queued(session: &CodexSession) -> Result<(), AdapterError> {
    session
        .send_message_inner(
            "queued input".into(),
            Vec::new(),
            None,
            Some("queued".into()),
        )
        .await
}

fn turn_started(handlers: &JsonRpcHandlers, thread: &str) {
    let params = json!({"threadId":thread,"turn":{"id":"new-turn"}});
    (handlers.on_notification)("turn/started".into(), params);
}

/// The prompt left the queue, then Stop paused it or a sub-agent's turn
/// started before the writer's final check.
#[tokio::test]
async fn a_stop_or_a_busy_child_before_the_stdin_write_cancels_the_queued_start() {
    for (by_stop, quiescence) in [(true, Quiet), (false, Busy)] {
        let (session, client, mut lines) = connected();
        open_child_card(&session);
        let handlers = handlers(&session);
        let paused = Arc::new(AtomicBool::new(false));
        // What the guard was told, and whether the state was locked meanwhile.
        let seen = Arc::new(Mutex::new(Vec::new()));
        let (pause, record, state) = (paused.clone(), seen.clone(), session.state.clone());
        let guard = move |quiescence| {
            let locked = state.try_lock().is_err();
            record.lock().unwrap().push((quiescence, locked));
            quiescence == Quiet && !pause.load(Ordering::SeqCst)
        };
        session.guard_queued_write("queued".into(), Box::new(guard));
        let start = send_queued(&session);
        tokio::pin!(start);
        let (line, _) = next_line(start.as_mut(), &mut lines).await;
        if by_stop {
            paused.store(true, Ordering::SeqCst);
            session.interrupt_inner().await.unwrap();
        } else {
            turn_started(&handlers, "child");
        }
        assert!(!client.test_allow_write(&line), "by stop: {by_stop}");
        assert_eq!(*seen.lock().unwrap(), [(quiescence, true)]);
        let refused = start.await;
        assert!(matches!(refused, Err(AdapterError::DeliveryRejected(_))));
        assert!(!session.state.lock().unwrap().turn_start_pending);
        assert!(lines.try_recv().is_err());
    }
}

#[tokio::test]
async fn stop_after_write_interrupts_when_turn_id_arrives() {
    let (session, client, mut lines) = connected();
    let handlers = handlers(&session);
    let start = send_queued(&session);
    tokio::pin!(start);
    let (line, rpc) = next_line(start.as_mut(), &mut lines).await;
    assert_eq!(rpc["method"], "turn/start");
    assert!(client.test_allow_write(&line));
    let stop = session.interrupt_inner();
    tokio::pin!(stop);
    std::future::poll_fn(|cx| {
        assert!(stop.as_mut().poll(cx).is_pending());
        std::task::Poll::Ready(())
    })
    .await;
    assert!(lines.try_recv().is_err());

    turn_started(&handlers, "thread");
    assert_eq!(session.input_quiescence(), Busy);
    let (_, rpc) = next_line(stop.as_mut(), &mut lines).await;
    assert_eq!(rpc["method"], "turn/interrupt");
    assert_eq!(
        rpc["params"],
        json!({"threadId":"thread","turnId":"new-turn"})
    );
    client.test_acknowledge(rpc["id"].as_i64().unwrap());
    let turn = json!({"id":"new-turn","status":"interrupted","items":[]});
    let params = json!({"threadId":"thread","turn":turn});
    (handlers.on_notification)("turn/completed".into(), params);
    stop.await.unwrap();
    assert_eq!(session.input_quiescence(), Quiet);
}

#[tokio::test]
async fn prompt_rpc_preserves_rejected_versus_unconfirmed_acceptance() {
    for rejected in [true, false] {
        let (session, client, mut lines) = connected();
        let start = send_queued(&session);
        tokio::pin!(start);
        let (line, rpc) = next_line(start.as_mut(), &mut lines).await;
        assert!(client.test_allow_write(&line));
        if rejected {
            client.test_reject(rpc["id"].as_i64().unwrap());
        }
        let error = start.await.unwrap_err();
        assert_eq!(matches!(error, AdapterError::DeliveryRejected(_)), rejected);
    }
}

#[tokio::test]
async fn turning_fast_off_clears_the_tier_the_thread_keeps() {
    let (session, _client, mut lines) = connected();
    for (fast, tier) in [(true, json!("fast")), (false, Value::Null)] {
        let tuning = ResolvedTuning {
            effort: None,
            fast,
            ultracode: false,
            adaptive_thinking: false,
        };
        session.apply_tuning(tuning).await.unwrap();
        let start = send_queued(&session);
        tokio::pin!(start);
        let (_, rpc) = next_line(start.as_mut(), &mut lines).await;
        assert_eq!(rpc["params"].get("serviceTier"), Some(&tier));
    }
}

/// A stdin pipe that delivers a sub-agent's `turn/started` the moment the
/// writer offers it bytes, if the session state is free to take the event.
/// The event lands between the final check and the first byte unless the
/// check still holds the state lock.
struct RacingPipe {
    state: Arc<Mutex<CodexSessionState>>,
    handlers: JsonRpcHandlers,
    raced: Arc<AtomicBool>,
    bytes: Arc<Mutex<Vec<u8>>>,
}

impl tokio::io::AsyncWrite for RacingPipe {
    fn poll_write(
        self: std::pin::Pin<&mut Self>,
        _: &mut std::task::Context<'_>,
        buf: &[u8],
    ) -> std::task::Poll<std::io::Result<usize>> {
        let free = self.state.try_lock().is_ok();
        if free {
            turn_started(&self.handlers, "child");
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

/// Writes only while quiet, and counts its commits.
struct QuietOnly(Arc<AtomicUsize>);
impl QueuedWriteGuard for QuietOnly {
    fn admit(&mut self, quiescence: InputQuiescence, write: &mut dyn FnMut() -> FirstWrite) {
        if quiescence == Quiet {
            write();
        }
    }
    fn committed(&mut self) {
        self.0.fetch_add(1, Ordering::SeqCst);
    }
}

#[tokio::test]
async fn no_child_event_lands_between_the_final_check_and_the_first_byte() {
    let (session, _, _) = connected();
    open_child_card(&session);
    let (raced, bytes) = (
        Arc::<AtomicBool>::default(),
        Arc::<Mutex<Vec<u8>>>::default(),
    );
    let pipe = RacingPipe {
        state: session.state.clone(),
        handlers: handlers(&session),
        raced: raced.clone(),
        bytes: bytes.clone(),
    };
    *session.client.lock().unwrap() = Some(Arc::new(JsonRpcClient::test_piped(pipe)));
    let commits = Arc::new(AtomicUsize::new(0));
    session.guard_queued_write("queued".into(), Box::new(QuietOnly(commits.clone())));
    tokio::select! {
        early = send_queued(&session) => panic!("never written: {early:?}"),
        () = async {
            while commits.load(Ordering::SeqCst) == 0 {
                tokio::task::yield_now().await;
            }
        } => {}
    }
    let rpc: Value = serde_json::from_slice(&bytes.lock().unwrap()).unwrap();
    assert_eq!(rpc["method"], "turn/start");
    assert_eq!(commits.load(Ordering::SeqCst), 1);
    assert!(
        !raced.load(Ordering::SeqCst),
        "a child turn was reported after the check passed and before the first byte"
    );
    assert!(session.state.lock().unwrap().turn_start_pending);
}
