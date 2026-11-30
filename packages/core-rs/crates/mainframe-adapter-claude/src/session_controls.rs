use super::*;
impl ClaudeSession {
    pub(crate) fn reset_permission_report(&self, base_mode: &str, planning: bool) {
        *self.permission_report.lock_recover() = PermissionReport {
            effective: None,
            auto_request_pending: base_mode == "auto" && !planning,
        };
    }

    pub(crate) fn record_permission_mode(&self, mode: PermissionMode, sink: &dyn SessionSink) {
        let (changed, refused) = {
            let mut report = self.permission_report.lock_recover();
            let refused = report.auto_request_pending && mode != PermissionMode::Auto;
            report.auto_request_pending &= !refused;
            (report.effective.replace(mode) != Some(mode), refused)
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
        *self.base_permission_mode.lock_recover() = cli_mode.clone();
        self.permission_report.lock_recover().auto_request_pending = mode == ExecutionMode::Auto;
        self.write_cli_permission_mode(&cli_mode);
        Ok(())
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
        self.permission_report.lock_recover().auto_request_pending = false;
        self.write_cli_permission_mode(&mode);
        Ok(())
    }
    pub(super) fn write_cli_permission_mode(&self, cli_mode: &str) {
        let stdin = self.stdin_clone();
        self.send_control(
            stdin.as_ref(),
            &json!({ "subtype": "set_permission_mode", "mode": cli_mode }),
        );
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
        let raw = self.await_terminal(request, subtype).await;
        if raw
            .as_ref()
            .and_then(|v| v.get("subtype"))
            .and_then(Value::as_str)
            == Some("success")
        {
            return Ok(());
        }
        let err = raw
            .as_ref()
            .and_then(|v| v.get("error"))
            .and_then(Value::as_str)
            .unwrap_or("timeout");
        Err(AdapterError::ControlFailed {
            subtype: subtype.to_string(),
            reason: err.to_string(),
        })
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
        .await
    }
    pub async fn apply_tuning(&self, tuning: ResolvedTuning) -> Result<(), AdapterError> {
        if !self.is_spawned() {
            return Err(AdapterError::NotSpawned(self.id.clone()));
        }
        self.require_success(
            json!({ "subtype": "apply_flag_settings", "settings": tuning_to_flag_settings(&tuning) }),
            "apply_flag_settings",
        )
        .await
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
