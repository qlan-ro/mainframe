use super::*;
impl CodexSession {
    pub(super) async fn send_message_inner(
        &self,
        message: String,
        images: Vec<ImageInput>,
        uuid: Option<String>,
    ) -> Result<(), AdapterError> {
        let client = self.client.lock_recover().clone();
        let Some(client) = client.filter(|client| !client.is_closing()) else {
            return Err(AdapterError::NotSpawned(self.id.clone()));
        };

        let generation = {
            let mut state = self.state.lock_recover();
            state.send_generation += 1;
            state.preparing_send = true;
            self.touch_activity();
            state.send_generation
        };
        let _preparation = SendPreparation(&self.state, generation);
        let crate::user_input::TurnInput {
            input,
            undeliverable,
        } = crate::user_input::build_turn_input(&message, &images);
        let input = serde_json::to_value(&input).map_err(AdapterError::from)?;

        let cfg = self.config.lock_recover().clone();
        let model = self.model_for_turn(cfg.model.clone()).await?;
        self.ensure_thread(
            &client,
            model.as_deref(),
            cfg.permission_mode,
            cfg.no_persistence,
        )
        .await?;

        let (thread_id, resolved_model) = self.resolve_prompt_model(model.as_deref())?;
        let mut p =
            self.prompt_params(input, model.as_deref(), &cfg, &thread_id, &resolved_model)?;
        if let Some(uuid) = &uuid {
            p.insert("clientUserMessageId".into(), Value::String(uuid.clone()));
        }
        self.start_turn(&client, p, uuid.as_deref(), generation)
            .await?;

        self.touch_activity();
        self.report_undeliverable(&undeliverable);
        if !client.is_closing() {
            *self.status.lock_recover() = AdapterProcessStatus::Running;
        }
        Ok(())
    }

    async fn start_turn(
        &self,
        client: &JsonRpcClient,
        params: Map<String, Value>,
        uuid: Option<&str>,
        generation: u64,
    ) -> Result<(), AdapterError> {
        let guard = uuid.and_then(|id| self.queued_write_guards.lock_recover().remove(id));
        self.state.lock_recover().turn_start_queued = true;
        let before_write = Box::new(TurnStartGate {
            generation,
            state: self.state.clone(),
            guard,
        });
        let result = client
            .request_guarded(
                "turn/start",
                Some(Value::Object(params)),
                Some(before_write),
            )
            .await;
        let _: TurnStartResult = de(result.map_err(|failure| match failure {
            crate::jsonrpc::RpcFailure::Rejected(error) => {
                let mut state = self.state.lock_recover();
                state.turn_start_pending = false;
                AdapterError::DeliveryRejected(error.0)
            }
            crate::jsonrpc::RpcFailure::NotWritten(error) => {
                AdapterError::DeliveryRejected(error.0)
            }
            crate::jsonrpc::RpcFailure::Unconfirmed(error) => AdapterError::Message(error.0),
        })?)?;
        Ok(())
    }

    fn resolve_prompt_model(&self, model: Option<&str>) -> Result<(String, String), AdapterError> {
        let mut state = self.state.lock_recover();
        let resolved_model = resolve_turn_model(model, state.reported_model.as_deref())
            .inspect_err(|err| {
                tracing::error!(
                    session_id = %self.id,
                    error = %err,
                    "cannot start turn without a model"
                );
            })?;
        state.resolved_turn_model = Some(resolved_model.clone());
        Ok((state.thread_id.clone().unwrap_or_default(), resolved_model))
    }

    fn prompt_params(
        &self,
        input: Value,
        model: Option<&str>,
        cfg: &PendingConfig,
        thread_id: &str,
        resolved_model: &str,
    ) -> Result<Map<String, Value>, AdapterError> {
        let (approval_policy, sandbox) = self.map_permission_mode(cfg.permission_mode);
        let default_resolved = ResolvedTuning {
            effort: None,
            fast: false,
            ultracode: false,
            adaptive_thinking: false,
        };
        let turn_cfg = build_turn_config(
            cfg.tuning.as_ref().unwrap_or(&default_resolved),
            &cfg.codex_provider_tuning,
            resolved_model,
            if cfg.plan_mode { "plan" } else { "default" },
        );

        let mut p = Map::new();
        p.insert("threadId".into(), json!(thread_id));
        p.insert("input".into(), input);
        p.insert("approvalPolicy".into(), json!(approval_policy));
        p.insert("sandboxPolicy".into(), self.map_sandbox_policy(&sandbox));
        p.insert(
            "collaborationMode".into(),
            serde_json::to_value(&turn_cfg.collaboration_mode).map_err(AdapterError::from)?,
        );
        if let Some(m) = model {
            p.insert("model".into(), json!(m));
        }
        if let Some(st) = &turn_cfg.service_tier {
            p.insert("serviceTier".into(), json!(st));
        }
        if let Some(pers) = &turn_cfg.personality {
            p.insert("personality".into(), json!(pers));
        }
        if let Some(sum) = &turn_cfg.summary {
            p.insert("summary".into(), json!(sum));
        }
        if cfg.orchestration_enabled {
            p.insert(
                "additionalContext".into(),
                crate::orchestration_args::additional_context(),
            );
        }
        Ok(p)
    }

    fn report_undeliverable(&self, undeliverable: &[crate::user_input::UndeliverableReason]) {
        if let Some(notice) = crate::user_input::undeliverable_notice(undeliverable) {
            tracing::warn!(
                session_id = %self.id,
                count = undeliverable.len(),
                "images not delivered"
            );
            self.sink.lock_recover().clone().on_cli_message(&notice);
        }
    }
}

/// The `turn/start` line on its way to stdin. The final check and the line's
/// first nonblocking write are one step under the state lock that child and
/// turn notifications take. A turn the server started but has not reported
/// yet is not seen, and the rest of a line the pipe took only in part goes
/// out once the server reads again (`QueuedWriteGuard`).
struct TurnStartGate {
    generation: u64,
    state: Arc<Mutex<CodexSessionState>>,
    guard: Option<mainframe_adapter_api::adapter::QueuedWriteCheck>,
}

impl mainframe_runtime::process::WriteGate for TurnStartGate {
    fn admit(&mut self, write: &mut dyn FnMut() -> mainframe_runtime::process::FirstWrite) {
        use mainframe_runtime::process::FirstWrite;
        {
            let mut state = self.state.lock_recover();
            if state.preparing_send && state.send_generation == self.generation {
                let quiescence = if self
                    .guard
                    .as_ref()
                    .is_some_and(|guard| guard.waits_only_for_turn())
                {
                    state.turn_quiescence()
                } else {
                    state.input_quiescence()
                };
                let mut outcome = None;
                match self.guard.as_mut() {
                    Some(guard) => guard.admit(quiescence, &mut || *outcome.insert(write())),
                    None => outcome = Some(write()),
                }
                if outcome == Some(FirstWrite::Accepted) {
                    state.preparing_send = false;
                    state.turn_start_queued = false;
                    state.turn_start_pending = true;
                }
            }
        }
        if let Some(guard) = self.guard.as_mut() {
            guard.released();
        }
    }

    fn committed(&mut self) {
        if let Some(guard) = self.guard.as_mut() {
            guard.committed();
        }
    }
}

struct SendPreparation<'a>(&'a Mutex<CodexSessionState>, u64);

impl Drop for SendPreparation<'_> {
    fn drop(&mut self) {
        let mut state = self.0.lock_recover();
        if state.send_generation == self.1 {
            state.preparing_send = false;
            state.turn_start_queued = false;
        }
    }
}
