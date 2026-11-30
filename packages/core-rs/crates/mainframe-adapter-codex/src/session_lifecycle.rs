use super::turn_health::observe_running_tools;
use super::*;
impl CodexSession {
    pub(super) fn respond_inner(&self, response: &ControlResponse) -> Result<(), AdapterError> {
        let intake = self.idle_intake.lock_recover().clone();
        let Some(_intake) = intake.enter() else {
            return Ok(());
        };
        if let Some(approval) = self.approval_handler.lock_recover().as_ref() {
            approval.resolve(response).map_err(AdapterError::from)?;
        }
        Ok(())
    }
    pub(super) async fn kill_inner(&self) -> Result<(), AdapterError> {
        let client = self.client.lock_recover().clone();
        if let Some(client) = client {
            if let Some(approval) = self.approval_handler.lock_recover().as_ref() {
                approval.reject_all();
            }
            close_client(&client).await?;
        } else {
            let sink = self.sink.lock_recover().clone();
            clear_after_exit(&self.state, &*sink);
        }
        Ok(())
    }
    pub(super) async fn interrupt_inner(&self) -> Result<(), AdapterError> {
        let maintenance = self.state.lock_recover().maintenance.clone();
        if !maintenance.ready() {
            maintenance.timeout();
            return Ok(());
        }
        self.state.lock_recover().command_state.clear();
        let client = self.client.lock_recover().clone();
        let Some(client) = client else {
            return Ok(());
        };
        if !client.is_closing()
            && matches!(
                tokio::time::timeout(Duration::from_secs(5), self.interrupt_active_turn(&client))
                    .await,
                Ok(Ok(()))
            )
        {
            return Ok(());
        }
        if let Some(approval) = self.approval_handler.lock_recover().as_ref() {
            approval.reject_all();
        }
        close_client(&client).await
    }

    async fn interrupt_active_turn(&self, client: &JsonRpcClient) -> Result<(), AdapterError> {
        let mut requested = false;
        loop {
            let (thread, turn, starting) = {
                let state = self.state.lock_recover();
                (
                    state.thread_id.clone(),
                    state.current_turn_id.clone(),
                    state.turn_start_pending,
                )
            };
            if client.is_closing() {
                return Err(AdapterError::Message("Codex app-server is closing".into()));
            }
            if turn.is_none() && !starting {
                return Ok(());
            }
            if !requested && let (Some(thread), Some(turn)) = (thread, turn) {
                interrupt_turn(client, thread, turn).await?;
                requested = true;
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }

    pub(super) fn build_handlers(&self, approval: Arc<ApprovalHandler>) -> JsonRpcHandlers {
        let state_x = self.state.clone();
        let sink_e = self.sink.clone();
        let state_e = self.state.clone();
        let status_x = self.status.clone();
        let client_slot_x = self.client.clone();
        let sink_x = self.sink.clone();
        let on_exit_cb = self.on_exit_callback.clone();

        let intake = Arc::new(idle_intake::Intake::default());
        *self.idle_intake.lock_recover() = intake.clone();
        let error_span = self.span.clone();
        let exit_span = self.span.clone();
        JsonRpcHandlers {
            on_notification: self.notification_handler(approval.clone(), intake.clone()),
            on_request: self.request_handler(approval.clone(), intake),
            on_error: Box::new(move |error| {
                let _span = error_span.enter();
                if state_e.lock_recover().maintenance.suppressing() {
                    return;
                }
                let s = sink_e.lock_recover().clone();
                s.on_error(AdapterError::Message(error));
            }),
            on_exit: Box::new(move |code| {
                let _span = exit_span.enter();
                let s = sink_x.lock_recover().clone();
                approval.cancel_on_exit();
                clear_after_exit(&state_x, &*s);
                *status_x.lock_recover() = AdapterProcessStatus::Stopped;
                s.on_exit(code);
                if let Some(cb) = on_exit_cb.lock_recover().take() {
                    cb();
                }
                *client_slot_x.lock_recover() = None;
            }),
        }
    }
    fn notification_handler(
        &self,
        approval: Arc<ApprovalHandler>,
        intake: Arc<idle_intake::Intake>,
    ) -> Box<dyn Fn(String, Value) + Send + Sync> {
        let sink = self.sink.clone();
        let state = self.state.clone();
        let client = self.client.clone();
        let activity = self.last_activity_ms.clone();
        let span = self.span.clone();
        Box::new(move |method, params| {
            let Some(_intake) = intake.enter() else {
                return;
            };
            let _span = span.enter();
            if is_activity_notification(&method) {
                activity.fetch_max(mainframe_types::time::now_ms(), Ordering::SeqCst);
            }
            if method == "serverRequest/resolved" {
                approval.handle_resolved(&params);
                return;
            }
            let sink = sink.lock_recover().clone();
            let reconcile = {
                let mut state = state.lock_recover();
                observe_running_tools(&method, &params, &mut state);
                handle_notification(&method, &params, &sink, &mut state);
                std::mem::take(&mut state.children_to_reconcile)
            };
            if !reconcile.is_empty()
                && let Some(client) = client.lock_recover().clone()
            {
                let (state, sink) = (state.clone(), sink.clone());
                crate::child_work::reconcile_status(reconcile, client, state, sink);
            }
        })
    }

    fn request_handler(
        &self,
        approval: Arc<ApprovalHandler>,
        intake: Arc<idle_intake::Intake>,
    ) -> Box<dyn Fn(String, Value, crate::types::RequestId) + Send + Sync> {
        let state_r = self.state.clone();
        let config_r = self.config.clone();
        let client_slot_r = self.client.clone();
        let approval_r = approval;
        let span = self.span.clone();
        let activity = self.last_activity_ms.clone();
        Box::new(move |method, params, id| {
            let Some(_intake) = intake.enter() else {
                return;
            };
            let _span = span.enter();
            activity.fetch_max(mainframe_types::time::now_ms(), Ordering::SeqCst);
            let plan_mode = config_r.lock_recover().plan_mode;
            let current_turn_plan = state_r.lock_recover().current_turn_plan.clone();
            approval_r.set_plan_context(PlanContext {
                plan_mode,
                current_turn_plan,
            });
            let cs = client_slot_r.clone();
            let activity = activity.clone();
            approval_r.handle_request(
                &method,
                &params,
                id,
                Box::new(move |rpc_id, result| {
                    activity.fetch_max(mainframe_types::time::now_ms(), Ordering::SeqCst);
                    match cs.lock_recover().as_ref() {
                        Some(c) => c.respond(rpc_id, result),
                        None => Ok(()),
                    }
                }),
            );
        })
    }
}

async fn close_client(client: &JsonRpcClient) -> Result<(), AdapterError> {
    client.close();
    tokio::time::timeout(Duration::from_secs(3), client.closed())
        .await
        .map_err(|_| AdapterError::Message("Codex app-server termination was not confirmed".into()))
}

async fn interrupt_turn(
    client: &JsonRpcClient,
    thread_id: String,
    turn_id: String,
) -> Result<(), AdapterError> {
    client
        .request(
            "turn/interrupt",
            Some(json!({ "threadId": thread_id, "turnId": turn_id })),
        )
        .await
        .map_err(AdapterError::from)?;
    Ok(())
}

fn is_activity_notification(method: &str) -> bool {
    method.starts_with("item/")
        || method.starts_with("turn/")
        || matches!(
            method,
            "thread/started" | "thread/compacted" | "serverRequest/resolved"
        )
}

pub(super) fn clear_after_exit(state: &Mutex<CodexSessionState>, sink: &dyn SessionSink) {
    let mut state = state.lock_recover();
    state.presentation.invalidate_unfinished(sink);
    state.current_turn_id = None;
    state.clear_transient();
}

pub(super) struct NullSink;
impl SessionSink for NullSink {
    fn on_init(&self, _session_id: &str) {}
    fn on_message(
        &self,
        _content: Vec<mainframe_types::chat::MessageContent>,
        _metadata: Option<mainframe_types::adapter::MessageMetadata>,
    ) {
    }
    fn on_tool_result(
        &self,
        _content: Vec<mainframe_types::chat::MessageContent>,
        _vendor_id: Option<String>,
    ) {
    }
    fn on_permission(&self, _request: mainframe_adapter_api::ControlRequest) {}
    fn on_result(&self, _data: mainframe_types::adapter::SessionResult) {}
    fn on_exit(&self, _code: Option<i32>) {}
    fn on_error(&self, _error: AdapterError) {}
    fn on_compact(&self, _vendor_id: Option<&str>) {}
    fn on_compact_start(&self) {}
    fn on_context_usage(&self, _usage: mainframe_types::adapter::ContextUsage) {}
    fn on_plan_file(&self, _file_path: &str) {}
    fn on_skill_file(&self, _entry: SkillFileEntry) {}
    fn on_queued_processed(&self, _uuid: &str) {}
    fn on_todo_update(&self, _todos: Vec<mainframe_types::chat::TodoItem>) {}
    fn on_pr_detected(&self, _pr: mainframe_types::adapter::DetectedPr) {}
    fn on_cli_message(&self, _text: &str) {}
    fn on_skill_loaded(&self, _entry: mainframe_adapter_api::LoadedSkill) {}
    fn on_subagent_child(
        &self,
        _parent_tool_use_id: &str,
        _blocks: Vec<mainframe_types::chat::MessageContent>,
    ) {
    }
}

pub(super) fn null_sink() -> Arc<dyn SessionSink> {
    Arc::new(NullSink)
}
