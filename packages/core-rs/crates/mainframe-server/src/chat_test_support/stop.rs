//! How a live stub's session takes the user's Stop. By default it accepts
//! it at once, or refuses it when told to. With `codex_stop` set it stops as
//! the Codex adapter does (`session_interrupt.rs`): with no turn running
//! there is nothing to stop; otherwise it waits up to [`CODEX_STOP_WAIT`] for
//! the turn to end, then closes the provider process and reports the Stop
//! as forced. Told to refuse as well, it cannot confirm the process exited,
//! and the turn runs on until the test ends it.

use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use mainframe_adapter_api::AdapterError;
use mainframe_runtime::test_support::poll_until;
use mainframe_types::adapter::{InterruptOutcome, SessionResult};

use super::{LiveStub, StubSession};

/// How long Codex waits for an interrupted turn to end before it closes the
/// app-server.
pub(crate) const CODEX_STOP_WAIT: Duration = Duration::from_secs(5);

pub(super) async fn kill(session: &StubSession) -> Result<(), AdapterError> {
    session.kills.fetch_add(1, Ordering::SeqCst);
    let Some(live) = &session.live else {
        return Ok(());
    };
    if live.refuse_kill.load(Ordering::SeqCst) {
        return Err(AdapterError::Timeout("the stub never stops"));
    }
    if live.exit_on_kill.load(Ordering::SeqCst) {
        session.spawned.store(false, Ordering::SeqCst);
        let sink = live.sink(&session.chat_id);
        let late = live.late_exit.load(Ordering::SeqCst);
        let (closed, wait_closed) = tokio::sync::oneshot::channel();
        tokio::spawn(async move {
            if !late {
                sink.on_exit(None);
            }
            let _ = /* expected */ closed.send(());
            if late {
                sink.on_exit(None);
            }
        });
        let _ = /* expected */ wait_closed.await;
    }
    Ok(())
}

pub(super) async fn interrupt(live: Option<&LiveStub>) -> Result<(), AdapterError> {
    if live.is_some_and(|live| live.refuse_interrupt.load(Ordering::SeqCst)) {
        return Err(AdapterError::Timeout("the stub ignores the Stop"));
    }
    Ok(())
}

pub(super) async fn interrupt_with_outcome(
    session: &StubSession,
) -> Result<InterruptOutcome, AdapterError> {
    match &session.live {
        Some(live) if live.codex_stop.load(Ordering::SeqCst) => {
            stop_like_codex(session, live).await
        }
        live => interrupt(live.as_deref())
            .await
            .map(|()| InterruptOutcome::Stopped),
    }
}

async fn stop_like_codex(
    session: &StubSession,
    live: &Arc<LiveStub>,
) -> Result<InterruptOutcome, AdapterError> {
    let chat_id = session.chat_id.as_str();
    if !live.turn_running(chat_id) {
        return Ok(InterruptOutcome::NothingToStop);
    }
    live.stop_waits.notify_one();
    let ended = {
        let (live, chat_id) = (Arc::clone(live), chat_id.to_owned());
        move || std::future::ready(!live.turn_running(&chat_id))
    };
    let poll = Duration::from_millis(25);
    if poll_until(CODEX_STOP_WAIT, poll, ended).await.is_ok() {
        return Ok(InterruptOutcome::Stopped);
    }
    let sink = live.sink(chat_id);
    sink.on_force_stopping();
    if live.refuse_interrupt.load(Ordering::SeqCst) {
        let unconfirmed = "Codex app-server termination was not confirmed";
        return Err(AdapterError::Message(unconfirmed.into()));
    }
    session.spawned.store(false, Ordering::SeqCst);
    live.running.lock().unwrap().remove(chat_id);
    sink.on_exit(None);
    Ok(InterruptOutcome::ForceStopped)
}

impl LiveStub {
    /// The session for `chat_id` was sent `message`, which starts its turn.
    pub(super) fn record_send(&self, chat_id: &str, message: String) {
        self.sent
            .lock()
            .unwrap()
            .push((chat_id.to_owned(), message));
        self.running.lock().unwrap().insert(chat_id.to_owned());
    }

    /// Whether the provider is running a turn for `chat_id`.
    pub(crate) fn turn_running(&self, chat_id: &str) -> bool {
        self.running.lock().unwrap().contains(chat_id)
    }

    /// The provider's turn ends unseen: the daemon still counts it working.
    pub(crate) fn lose_turn(&self, chat_id: &str) {
        self.running.lock().unwrap().remove(chat_id);
    }

    /// The provider ends `chat_id`'s turn with `subtype`; Codex reports a
    /// turn it interrupted as `"interrupted"`.
    pub(crate) fn end_turn(&self, chat_id: &str, subtype: &str) {
        self.running.lock().unwrap().remove(chat_id);
        self.sink(chat_id).on_result(SessionResult {
            cut_off: None,
            total_cost_usd: None,
            usage: None,
            context_tokens: None,
            subtype: Some(subtype.to_owned()),
            result: None,
            is_error: Some(false),
        });
    }
}
