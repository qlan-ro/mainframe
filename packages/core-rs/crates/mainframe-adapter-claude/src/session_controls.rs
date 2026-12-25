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

    pub(super) fn not_written(
        &self,
        error: crate::session_control::StdinWriteError,
    ) -> AdapterError {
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
