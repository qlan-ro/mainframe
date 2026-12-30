use super::*;

impl ChatLifecycleManager {
    pub(super) fn announce_spawn(
        &self,
        chat_id: &str,
        process: mainframe_types::adapter::AdapterProcess,
    ) {
        info!(chat_id, "chat session started");
        self.shared.emit(DaemonEvent::ProcessStarted {
            chat_id: chat_id.to_owned(),
            process,
        });
        self.announce_effort(chat_id);
        if self
            .shared
            .deps
            .idle_queue_list(chat_id)
            .is_ok_and(|queue| {
                queue.iter().any(|input| {
                    input.task_result_title().is_some() && input.delivery.ready_to_dispatch()
                })
            })
        {
            self.shared.schedule_maintenance_drain(chat_id);
        }
    }

    /// Broadcasts the chat again when its live session holds an effort, which the snapshot carries.
    fn announce_effort(&self, chat_id: &str) {
        let Some(cell) = self.get_active(chat_id) else {
            return;
        };
        let (session, chat) = {
            let guard = cell.lock_recover();
            (guard.session.clone(), guard.chat.clone())
        };
        if session.is_some_and(|session| session.effort().next.is_some()) {
            self.shared
                .emit(DaemonEvent::ChatUpdated { chat, reason: None });
        }
    }

    pub(crate) async fn finish_closing_session(&self, chat_id: &str) -> Result<(), AdapterError> {
        let session = self
            .get_active(chat_id)
            .and_then(|cell| cell.lock_recover().session.clone());
        if let Some(session) = session
            && session.is_closing()
        {
            session.kill().await?;
        }
        Ok(())
    }

    pub(super) async fn load_chat_for_start(&self, chat_id: &str) -> Result<(), AdapterError> {
        self.finish_closing_session(chat_id).await?;
        self.load_chat(chat_id).await;
        Ok(())
    }

    pub(super) async fn session_spawn_options(
        &self,
        chat_id: &str,
        chat: &Chat,
        no_persistence: bool,
    ) -> SessionSpawnOptions {
        let executable_path = self
            .provider_setting(&chat.adapter_id, "executablePath")
            .await;
        let system_prompt = if chat.adapter_id == "claude" {
            self.provider_setting(&chat.adapter_id, "systemPrompt")
                .await
        } else {
            None
        };
        let small_fast_model = self
            .provider_setting(&chat.adapter_id, "cliproxySmallFastModel")
            .await;
        let default_model = self.default_model_for(&chat.adapter_id).await;
        let model = chat.model.clone().or_else(|| default_model.clone());
        let deps = &self.shared.deps;
        let tuning = deps.resolve_tuning(chat_id, model.as_deref()).await;

        SessionSpawnOptions {
            model,
            permission_mode: chat.permission_mode,
            plan_mode: Some(chat.plan_mode.unwrap_or(false)),
            executable_path,
            system_prompt,
            tuning,
            small_fast_model,
            default_model,
            no_persistence: Some(no_persistence),
            orchestration_mcp: None,
            read_only: false,
        }
    }

    pub(super) fn create_start_session(
        &self,
        chat_id: &str,
        chat: &Chat,
        cwd: String,
    ) -> Result<Arc<dyn mainframe_adapter_api::AdapterSession>, LifecycleError> {
        let fork_source = self
            .shared
            .deps
            .get_pending_fork(chat_id)?
            .map(|pending| pending.fork_source);
        let session = self
            .shared
            .deps
            .create_session(
                &chat.adapter_id,
                SessionOptions {
                    codex_home: None,
                    project_path: cwd,
                    chat_id: chat.vendor_session_id.clone(),
                    mainframe_chat_id: chat_id.to_string(),
                    session_file_path: chat.session_file_path.clone(),
                    fork_source,
                },
            )
            .ok_or_else(|| NotFound::new("Adapter", chat.adapter_id.clone()))?;
        Ok(session)
    }

    pub(super) fn finish_archive(&self, chat_id: &str) {
        self.shared.best_effort(
            chat_id,
            self.shared.deps.chats_update(
                chat_id,
                &ChatPatch {
                    status: Some(ChatStatus::Archived),
                    ..Default::default()
                },
            ),
            (),
        );
        info!(chat_id, "chat archived");
        self.shared.emit(DaemonEvent::ChatEnded {
            chat_id: chat_id.to_string(),
        });
    }
}
