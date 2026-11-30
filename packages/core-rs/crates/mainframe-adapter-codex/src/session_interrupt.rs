use mainframe_types::adapter::InterruptOutcome;

use super::lifecycle::close_client;
use super::*;

impl CodexSession {
    pub(super) async fn interrupt_inner(&self) -> Result<InterruptOutcome, AdapterError> {
        let maintenance = self.state.lock_recover().maintenance.clone();
        if !maintenance.ready() {
            maintenance.timeout();
            return Ok(InterruptOutcome::Stopped);
        }
        self.state.lock_recover().command_state.clear();
        let client = self.client.lock_recover().clone();
        let Some(client) = client else {
            return Ok(InterruptOutcome::NothingToStop);
        };
        let (generation, turn) = {
            let mut state = self.state.lock_recover();
            if state.turn_start_queued
                && !state.turn_start_pending
                && state.current_turn_id.is_none()
            {
                state.preparing_send = false;
                state.turn_start_queued = false;
                return Ok(InterruptOutcome::Stopped);
            }
            (state.send_generation, state.current_turn_id.clone())
        };
        let is_active = |state: &CodexSessionState| same_turn(state, generation, turn.as_deref());
        if !is_active(&self.state.lock_recover()) {
            return Ok(InterruptOutcome::NothingToStop);
        }
        let provider_inactive = self.wait_for_turn_end(&client, &is_active).await;
        {
            let mut state = self.state.lock_recover();
            if !is_active(&state) {
                return Ok(InterruptOutcome::Stopped);
            }
            if provider_inactive {
                let sink = self.sink.lock_recover().clone();
                settle_inactive_turn(&mut state, &sink);
                return Ok(InterruptOutcome::Stopped);
            }
            client.close();
        }
        if let Some(approval) = self.approval_handler.lock_recover().as_ref() {
            approval.reject_all();
        }
        close_client(&client).await?;
        Ok(InterruptOutcome::ForceStopped)
    }

    async fn wait_for_turn_end(
        &self,
        client: &JsonRpcClient,
        is_active: impl Fn(&CodexSessionState) -> bool,
    ) -> bool {
        let mut provider_inactive = false;
        let _deadline = tokio::time::timeout(Duration::from_secs(5), async {
            let ended = async {
                while is_active(&self.state.lock_recover()) {
                    tokio::time::sleep(Duration::from_millis(25)).await;
                }
            };
            tokio::pin!(ended);
            tokio::select! {
                biased;
                () = &mut ended => {}
                inactive = self.request_turn_interrupt(client, &is_active) => {
                    provider_inactive = inactive;
                    ended.await;
                }
            }
        })
        .await;
        provider_inactive
    }

    async fn request_turn_interrupt(
        &self,
        client: &JsonRpcClient,
        is_active: impl Fn(&CodexSessionState) -> bool,
    ) -> bool {
        loop {
            let ids = {
                let state = self.state.lock_recover();
                if !is_active(&state) {
                    return false;
                }
                state.thread_id.clone().zip(state.current_turn_id.clone())
            };
            if let Some((thread, turn)) = ids {
                return interrupt_turn(client, thread, turn).await;
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }
}

fn same_turn(state: &CodexSessionState, generation: u64, turn: Option<&str>) -> bool {
    state.send_generation == generation
        && match turn {
            Some(turn) => state.current_turn_id.as_deref() == Some(turn),
            None => {
                state.preparing_send || state.turn_start_pending || state.current_turn_id.is_some()
            }
        }
}

async fn interrupt_turn(client: &JsonRpcClient, thread_id: String, turn_id: String) -> bool {
    use crate::jsonrpc::RpcFailure;
    match client
        .request_with_disposition(
            "turn/interrupt",
            Some(json!({ "threadId": thread_id, "turnId": turn_id })),
        )
        .await
    {
        Err(RpcFailure::Rejected(error)) => {
            error.0.eq_ignore_ascii_case("no active turn to interrupt")
        }
        _ => false,
    }
}

fn settle_inactive_turn(state: &mut CodexSessionState, sink: &Arc<dyn SessionSink>) {
    let turn = state.current_turn_id.clone();
    let thread = state.thread_id.clone();
    state.presentation.invalidate_unfinished(sink.as_ref());
    handle_notification(
        "turn/completed",
        &json!({"threadId": thread, "turn": {"id": turn, "status": "unknown", "items": []}}),
        sink,
        state,
    );
    state.reconciled_inactive_turn = turn;
}
