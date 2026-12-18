use super::*;
impl ClaudeSession {
    pub(super) async fn read_effective_model(&self) -> Option<String> {
        if !self.is_spawned() {
            return None;
        }
        let response = self
            .await_terminal(json!({"subtype": "get_settings"}), "get_settings")
            .await?;
        crate::effective_model::applied_model(&response).map(|model| {
            if self.is_endpoint_session() {
                format!("{}/{model}", cliproxy::ENDPOINT_ID)
            } else {
                model
            }
        })
    }

    pub(crate) fn reset_permission_report(&self, base_mode: &str, planning: bool) {
        *self.permission_report.lock_recover() = PermissionReport {
            effective: None,
            spawn_auto_pending: base_mode == "auto" && !planning,
            ..Default::default()
        };
    }

    pub(crate) fn record_permission_mode(
        &self,
        mode: Option<PermissionMode>,
        init: bool,
        sink: &dyn SessionSink,
    ) {
        let (changed, refused) = {
            let mut report = self.permission_report.lock_recover();
            let refused = init
                && std::mem::take(&mut report.spawn_auto_pending)
                && mode.is_some_and(|mode| mode != PermissionMode::Auto);
            let changed = mode.is_some_and(|mode| report.effective.replace(mode) != Some(mode));
            (changed, refused)
        };
        if changed || refused {
            sink.on_effective_permission_mode(refused);
        }
    }

    pub async fn set_permission_mode(&self, mode: ExecutionMode) -> Result<(), AdapterError> {
        if !self.is_spawned() {
            return Err(AdapterError::NotSpawned(self.id.clone()));
        }
        let cli_mode = execution_mode_cli(mode).to_string();
        if mode != ExecutionMode::Auto {
            let mut base_mode = self.base_permission_mode.lock_recover();
            self.write_cli_permission_mode(&cli_mode)?;
            *base_mode = cli_mode;
            return Ok(());
        }
        let previous = std::mem::replace(
            &mut *self.base_permission_mode.lock_recover(),
            cli_mode.clone(),
        );
        let fallback = crate::events::reported_permission_mode(&json!(previous))
            .filter(|mode| *mode != PermissionMode::Auto)
            .unwrap_or(PermissionMode::Default);
        self.request_live_auto(fallback).await;
        Ok(())
    }
    async fn request_live_auto(&self, fallback: PermissionMode) {
        let weak = self.weak_self.get().cloned();
        let sink = self.permission_report.lock_recover().sink.clone();
        let stdin = self.stdin_clone();
        let response = self
            .control
            .send_observed(
                stdin.as_ref(),
                &json!({ "subtype": "set_permission_mode", "mode": "auto" }),
                SendAwaitingOpts {
                    label: "set_permission_mode".into(),
                    timeout_ms: None,
                    is_terminal: None,
                },
                Some(Box::new(move |response| {
                    let Some(session) = weak.and_then(|weak| weak.upgrade()) else {
                        return;
                    };
                    let sink = sink.and_then(|sink| sink.upgrade());
                    match response
                        .as_ref()
                        .and_then(|value| value["subtype"].as_str())
                    {
                        Some("success") => session.record_permission_mode(
                            Some(PermissionMode::Auto),
                            false,
                            sink.as_deref().unwrap_or(&NullSink),
                        ),
                        Some("error") => {
                            if let Some(sink) = sink {
                                sink.on_effective_permission_mode(true);
                            }
                        }
                        _ => tracing::warn!("Unrecognised Claude Auto control response"),
                    }
                })),
            )
            .await
            .unwrap_or_default();
        if !is_terminal_ctrl(&response) {
            self.permission_report
                .lock_recover()
                .effective
                .get_or_insert(fallback);
        }
    }

    pub async fn set_plan_mode(&self, on: bool) -> Result<(), AdapterError> {
        if !self.is_spawned() {
            return Err(AdapterError::NotSpawned(self.id.clone()));
        }
        let mode = if on {
            "plan".to_string()
        } else {
            self.base_permission_mode.lock_recover().clone()
        };
        if mode == "auto" {
            self.request_live_auto(PermissionMode::Plan).await;
        } else {
            self.write_cli_permission_mode(&mode)?;
        }
        Ok(())
    }
    fn write_cli_permission_mode(&self, cli_mode: &str) -> Result<(), AdapterError> {
        let stdin = self
            .stdin_clone()
            .ok_or_else(|| AdapterError::NotSpawned(self.id.clone()))?;
        self.control
            .send(
                Some(&stdin),
                &json!({ "subtype": "set_permission_mode", "mode": cli_mode }),
            )
            .map_err(|error| self.not_written(error))?;
        Ok(())
    }
    fn not_written(&self, error: crate::session_control::StdinWriteError) -> AdapterError {
        match error {
            crate::session_control::StdinWriteError::Full => {
                AdapterError::StdinFull(self.id.clone())
            }
            crate::session_control::StdinWriteError::Closed => {
                AdapterError::NotSpawned(self.id.clone())
            }
        }
    }
    pub(super) fn record_chosen_model(&self, model: Option<&str>) {
        *self.chosen_model.lock_recover() = model
            .filter(|_| !mainframe_types::model_choice::inherits_model(model))
            .map(str::to_owned);
    }
    pub(super) async fn await_terminal(&self, request: Value, label: &str) -> Option<Value> {
        let stdin = self.stdin_clone();
        self.control
            .send_awaiting(
                stdin.as_ref(),
                &request,
                SendAwaitingOpts {
                    label: label.to_string(),
                    timeout_ms: None,
                    is_terminal: Some(Box::new(is_terminal_ctrl)),
                },
            )
            .await
    }
    pub(super) async fn require_success(
        &self,
        request: Value,
        subtype: &str,
    ) -> Result<(), AdapterError> {
        check_success(
            self.await_terminal(request, subtype).await.as_ref(),
            subtype,
        )
    }
    pub async fn set_model(&self, model: String) -> Result<(), AdapterError> {
        if !self.is_spawned() {
            return Err(AdapterError::NotSpawned(self.id.clone()));
        }
        let model = if model == "default" {
            let executable = self.executable.lock_recover().clone();
            crate::effective_model::required_probe(
                &executable,
                self.resolved_path.as_str(),
                &self.project_path,
            )
            .await?
        } else {
            model
        };
        let (_, bare) = cliproxy::split_endpoint(&model);
        self.require_success(
            json!({ "subtype": "set_model", "model": bare }),
            "set_model",
        )
        .await?;
        self.record_chosen_model(Some(&model));
        Ok(())
    }
    pub async fn apply_tuning(&self, tuning: ResolvedTuning) -> Result<(), AdapterError> {
        if !self.is_spawned() {
            return Err(AdapterError::NotSpawned(self.id.clone()));
        }
        let subtype = "apply_flag_settings";
        // The process can exit after the check above.
        let stdin = self
            .stdin_clone()
            .ok_or_else(|| AdapterError::NotSpawned(self.id.clone()))?;
        let raw = self
            .control
            .send_observed(
                Some(&stdin),
                &json!({ "subtype": subtype, "settings": tuning_to_flag_settings(&tuning) }),
                SendAwaitingOpts {
                    label: subtype.to_string(),
                    timeout_ms: None,
                    is_terminal: Some(Box::new(is_terminal_ctrl)),
                },
                Some(self.effort_recorder(tuning.effort)),
            )
            .await
            .map_err(|error| self.not_written(error))?;
        if raw.is_none() {
            // Unanswered: the CLI may or may not have taken it.
            *self.applied_effort.lock_recover() = Some(None);
        }
        check_success(raw.as_ref(), subtype)
    }

    /// Records `effort` once the CLI accepts it; a refusal leaves what ran before.
    pub(super) fn effort_recorder(
        &self,
        effort: Option<mainframe_types::adapter::EffortLevel>,
    ) -> crate::session_control::ResponseCallback {
        let applied = Arc::clone(&self.applied_effort);
        Box::new(move |raw| {
            let mut applied = applied.lock_recover();
            if check_success(raw.as_ref(), "apply_flag_settings").is_ok() {
                *applied = Some(effort);
            } else {
                applied.get_or_insert(None);
            }
        })
    }
}

fn check_success(raw: Option<&Value>, subtype: &str) -> Result<(), AdapterError> {
    match raw.and_then(|v| v["subtype"].as_str()) {
        Some("success") => Ok(()),
        _ => Err(control_failure(raw, subtype)),
    }
}

pub(super) fn is_terminal_ctrl(raw: &Option<Value>) -> bool {
    raw.as_ref()
        .and_then(|v| v.get("subtype"))
        .and_then(Value::as_str)
        .map(|s| s == "success" || s == "error")
        .unwrap_or(false)
}

pub(super) fn has_cancelled_flag(raw: &Option<Value>) -> bool {
    raw.as_ref()
        .and_then(|v| v.get("response"))
        .and_then(|r| r.get("cancelled"))
        .map(Value::is_boolean)
        .unwrap_or(false)
}

pub(super) fn execution_mode_cli(mode: ExecutionMode) -> &'static str {
    match mode {
        ExecutionMode::Default => "default",
        ExecutionMode::AcceptEdits => "acceptEdits",
        ExecutionMode::Auto => "auto",
        ExecutionMode::Yolo => "bypassPermissions",
    }
}

pub(super) fn control_failure(raw: Option<&Value>, subtype: &str) -> AdapterError {
    let err = raw
        .and_then(|v| v.get("error").or_else(|| v.get("response")?.get("error")))
        .and_then(Value::as_str)
        .unwrap_or("timeout");
    AdapterError::ControlFailed {
        subtype: subtype.to_string(),
        reason: err.to_string(),
    }
}

pub(super) fn is_control_error(raw: &Option<Value>) -> bool {
    raw.as_ref().and_then(|value| value["subtype"].as_str()) == Some("error")
}
