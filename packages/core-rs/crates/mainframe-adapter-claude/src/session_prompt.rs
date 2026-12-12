use super::*;
use crate::session_control::StdinWriteError;
impl ClaudeSession {
    pub(super) fn write_stdin(&self, line: String) -> Result<(), AdapterError> {
        let tx = self
            .stdin_clone()
            .ok_or_else(|| AdapterError::NotSpawned(self.id.clone()))?;
        let mut bytes = line.into_bytes();
        bytes.push(b'\n');
        self.queue_stdin(&tx, bytes)?;
        self.bump_last_activity();
        Ok(())
    }
    /// A line that starts a turn. A queued line is marked by its gate when written.
    fn write_prompt(&self, line: String, uuid: Option<&str>) -> Result<(), AdapterError> {
        let guards = self.queued_write_guards.lock_recover();
        let gated = uuid.is_some_and(|id| guards.contains_key(id));
        drop(guards);
        self.write_stdin(line)?;
        if !gated {
            self.quiescence.lock_recover().prompt_written(uuid);
        }
        Ok(())
    }
    fn queue_stdin(&self, tx: &StdinTx, bytes: Vec<u8>) -> Result<(), AdapterError> {
        match tx.try_write(bytes) {
            Ok(()) => Ok(()),
            Err(StdinWriteError::Closed) => Err(AdapterError::NotSpawned(self.id.clone())),
            Err(error @ StdinWriteError::Full) => {
                tracing::warn!(session_id = %self.id, %error, "stdin write rejected");
                Err(AdapterError::StdinFull(self.id.clone()))
            }
        }
    }
    pub async fn send_command(&self, command: String, args: String) -> Result<(), AdapterError> {
        if !self.is_spawned() {
            return Err(AdapterError::NotSpawned(self.id.clone()));
        }
        self.write_command(&command, &args, None, false)
    }
    pub(super) fn write_command(
        &self,
        command: &str,
        args: &str,
        uuid: Option<&str>,
        maintenance: bool,
    ) -> Result<(), AdapterError> {
        let chat_id = self.state().chat_id.clone();
        let text = if maintenance {
            format!("/{command} {args}").trim_end().to_owned()
        } else {
            format!(
                "<command-name>/{command}</command-name>\n<command-message>{command}</command-message>\n<command-args>{args}</command-args>"
            )
        };
        let mut payload = json!({
            "type": "user",
            "session_id": chat_id,
            "message": { "role": "user", "content": [{ "type": "text", "text": text }] },
            "parent_tool_use_id": null,
        });
        if let Some(uuid) = uuid {
            payload["uuid"] = json!(uuid);
        }
        if maintenance {
            let tx = self
                .available_stdin()
                .ok_or_else(|| AdapterError::NotSpawned(self.id.clone()))?;
            let mut bytes = payload.to_string().into_bytes();
            bytes.push(b'\n');
            tx.try_write(bytes)
                .map_err(|_| AdapterError::Message("native compaction stdin unavailable".into()))
        } else {
            self.write_prompt(payload.to_string(), uuid)
        }
    }
    pub async fn send_message(
        &self,
        message: String,
        images: Vec<ImageInput>,
        uuid: Option<String>,
    ) -> Result<(), AdapterError> {
        if !self.is_spawned() {
            return Err(AdapterError::NotSpawned(self.id.clone()));
        }
        let chat_id = self.state().chat_id.clone();
        let payload =
            crate::user_payload::build_user_payload(&chat_id, &message, &images, uuid.as_deref());
        self.write_prompt(payload.to_string(), uuid.as_deref())
    }
    /// A user message the CLI folds into the running turn at its next tool
    /// boundary (`priority: "next"`). Never `"now"`: that aborts in-flight
    /// tool batches (`terminal_reason: "aborted_tools"`).
    pub(super) async fn write_steer(
        &self,
        message: String,
        images: Vec<ImageInput>,
        uuid: Option<String>,
        synthetic: bool,
    ) -> Result<(), AdapterError> {
        if !self.is_spawned() {
            return Err(AdapterError::NotSpawned(self.id.clone()));
        }
        let chat_id = self.state().chat_id.clone();
        let payload = crate::user_payload::build_steer_payload(
            &chat_id,
            &message,
            &images,
            uuid.as_deref(),
            synthetic,
        );
        self.write_stdin(payload.to_string())
    }
    pub async fn respond_to_permission(
        &self,
        mut response: ControlResponse,
    ) -> Result<(), AdapterError> {
        let Some(tx) = self.available_stdin() else {
            tracing::error!(
                session_id = %self.id,
                request_id = %response.request_id,
                tool_name = ?response.tool_name,
                "stdin unavailable, response dropped"
            );
            return Err(AdapterError::NotSpawned(self.id.clone()));
        };
        let behavior_str = if response.behavior == ControlBehavior::Allow {
            "allow"
        } else {
            "deny"
        };
        let inner = permission_inner(&response, behavior_str);
        let payload = json!({
            "type": "control_response",
            "response": {
                "subtype": "success",
                "request_id": response.request_id,
                "response": inner,
            },
        });
        let json_str = payload.to_string();

        tracing::info!(
            session_id = %self.id,
            request_id = %response.request_id,
            tool_name = ?response.tool_name,
            behavior = %behavior_str,
            "writing permission response to stdin"
        );
        let mut bytes = json_str.into_bytes();
        bytes.push(b'\n');
        let Some(answers) = crate::question_answers::take(&mut response) else {
            return self.queue_stdin(&tx, bytes);
        };
        // Claude can emit the result while the sidecar is still being written.
        let _pending = crate::question_answers::PendingAnswer::new(
            response.tool_use_id.clone(),
            answers.clone(),
        );
        self.queue_stdin(&tx, bytes)?;
        if crate::question_answers::save(response.tool_use_id, answers)
            .await
            .is_err()
        {
            tracing::warn!("could not save structured question answers");
        }
        Ok(())
    }
    pub async fn cancel_queued_message(&self, uuid: String) -> Result<bool, AdapterError> {
        let Some(tx) = self.available_stdin() else {
            tracing::warn!(session_id = %self.id, uuid = %uuid, "stdin unavailable");
            return Ok(false);
        };
        let raw = self
            .control
            .send_awaiting(
                Some(&tx),
                &json!({ "subtype": "cancel_async_message", "message_uuid": uuid }),
                SendAwaitingOpts {
                    label: "cancel_async_message".to_string(),
                    timeout_ms: None,
                    is_terminal: Some(Box::new(|raw| {
                        has_cancelled_flag(raw) || super::controls::is_control_error(raw)
                    })),
                },
            )
            .await;
        if super::controls::is_control_error(&raw) {
            return Err(super::controls::control_failure(
                raw.as_ref(),
                "cancel_async_message",
            ));
        }
        let cancelled = raw
            .as_ref()
            .and_then(|v| v.get("response"))
            .and_then(|r| r.get("cancelled"))
            .and_then(Value::as_bool)
            .unwrap_or(false);
        if cancelled {
            self.quiescence.lock_recover().prompt_cancelled(Some(&uuid));
        }
        Ok(cancelled)
    }
    pub async fn stop_background_task(
        &self,
        task_id: String,
    ) -> Result<StopBackgroundTaskResult, AdapterError> {
        let Some(tx) = self.available_stdin() else {
            tracing::warn!(session_id = %self.id, task_id = %task_id, "stdin unavailable");
            return Ok(StopBackgroundTaskResult {
                ok: false,
                error: Some("stdin unavailable".to_string()),
            });
        };
        let raw = self
            .control
            .send_awaiting(
                Some(&tx),
                &json!({ "subtype": "stop_task", "task_id": task_id }),
                SendAwaitingOpts {
                    label: "stop_task".to_string(),
                    timeout_ms: None,
                    is_terminal: Some(Box::new(is_terminal_ctrl)),
                },
            )
            .await;
        if raw
            .as_ref()
            .and_then(|v| v.get("subtype"))
            .and_then(Value::as_str)
            == Some("success")
        {
            return Ok(StopBackgroundTaskResult {
                ok: true,
                error: None,
            });
        }
        let err = raw
            .as_ref()
            .and_then(|v| v.get("error"))
            .or_else(|| {
                raw.as_ref()
                    .and_then(|v| v.get("response"))
                    .and_then(|r| r.get("error"))
            })
            .and_then(Value::as_str)
            .unwrap_or("timeout")
            .to_string();
        Ok(StopBackgroundTaskResult {
            ok: false,
            error: Some(err),
        })
    }
}

fn permission_inner(response: &ControlResponse, behavior_str: &str) -> Value {
    let mut inner = json!({
        "behavior": behavior_str,
        "toolUseID": response.tool_use_id,
    });

    if response.behavior == ControlBehavior::Allow {
        if let Some(ui) = &response.updated_input {
            inner["updatedInput"] = serde_json::to_value(ui).unwrap_or(Value::Null);
        }
        if let Some(up) = response.updated_permissions.clone() {
            inner["updatedPermissions"] =
                serde_json::to_value(crate::permission_updates::forwardable_updates(up))
                    .unwrap_or(Value::Null);
        }
    } else {
        inner["message"] = Value::String(denial_message(response));
    }

    inner
}

fn denial_message(response: &ControlResponse) -> String {
    let tool_name = response.tool_name.as_deref();
    if tool_name == Some("ExitPlanMode") {
        let preamble = "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file).";
        match &response.message {
            Some(m) => {
                format!("{preamble} To tell you how to proceed, the user said:\n{m}")
            }
            None => format!(
                "{preamble} The user rejected the plan. Stay in plan mode and wait for new instructions from the user."
            ),
        }
    } else {
        response.message.clone().unwrap_or_else(|| {
            if tool_name == Some("AskUserQuestion") {
                "User skipped the question".to_string()
            } else {
                "User denied permission".to_string()
            }
        })
    }
}
