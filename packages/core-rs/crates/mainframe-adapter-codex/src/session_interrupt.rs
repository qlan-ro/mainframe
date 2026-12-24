use mainframe_types::adapter::InterruptOutcome;

use super::lifecycle::close_client;
use super::*;

impl CodexSession {
    pub(super) async fn interrupt_inner(&self) -> Result<InterruptOutcome, AdapterError> {
        let outcome = self.interrupt_parent().await?;
        if outcome != InterruptOutcome::ForceStopped && self.interrupt_helpers().await {
            return Ok(InterruptOutcome::Stopped);
        }
        Ok(outcome)
    }

    /// Codex's interrupt ends one thread's turn, so a helper still at work is
    /// interrupted on its own thread, and waited for. Whether any was.
    async fn interrupt_helpers(&self) -> bool {
        let Some(client) = self.client.lock_recover().clone() else {
            return false;
        };
        let helpers: Vec<String> = {
            let state = self.state.lock_recover();
            let unowned = &state.unowned_busy_threads;
            state.busy_children.iter().chain(unowned).cloned().collect()
        };
        let mut ending = std::collections::HashSet::new();
        let _deadline = tokio::time::timeout(Duration::from_secs(5), async {
            for thread in helpers {
                // An empty turn id ends whatever turn the thread runs.
                let params = json!({ "threadId": thread, "turnId": "" });
                match client.request("turn/interrupt", Some(params)).await {
                    Ok(_) => {
                        ending.insert(thread);
                    }
                    Err(error) => {
                        tracing::warn!(thread_id = thread, %error, "helper not interrupted");
                    }
                }
            }
            while !(self.state.lock_recover().busy_children).is_disjoint(&ending) {
                tokio::time::sleep(Duration::from_millis(25)).await;
            }
        })
        .await;
        !ending.is_empty()
    }

    async fn interrupt_parent(&self) -> Result<InterruptOutcome, AdapterError> {
        let maintenance = self.state.lock_recover().maintenance.clone();
        if !maintenance.ready() {
            maintenance.timeout();
            return Ok(InterruptOutcome::Stopped);
        }
        let (generation, turn) = {
            let mut state = self.state.lock_recover();
            if !state.turn_start_pending && state.current_turn_id.is_none() {
                return Ok(InterruptOutcome::NothingToStop);
            }
            state.command_state.clear();
            (state.send_generation, state.current_turn_id.clone())
        };
        let client = self.client.lock_recover().clone();
        let Some(client) = client else {
            return Ok(InterruptOutcome::NothingToStop);
        };
        let is_active = |state: &CodexSessionState| same_turn(state, generation, turn.as_deref());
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
            self.sink.lock_recover().on_force_stopping();
            client.close();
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
                    if inactive {
                        tokio::select! {
                            () = ended => {}
                            () = tokio::time::sleep(Duration::from_millis(500)) => {}
                        }
                    } else {
                        ended.await;
                    }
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
            None => state.turn_start_pending || state.current_turn_id.is_some(),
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
    if let Some((id, text)) = state.agent_message_partial.take_unfinished_message() {
        handle_notification(
            "item/completed",
            &json!({"threadId": thread, "turnId": turn, "item": {
                "id": id, "type": "agentMessage", "text": text
            }}),
            sink,
            state,
        );
    }
    handle_notification(
        "turn/completed",
        &json!({"threadId": thread, "turn": {"id": turn, "status": "unknown", "items": []}}),
        sink,
        state,
    );
    state.reconciled_inactive_turn = turn;
}
