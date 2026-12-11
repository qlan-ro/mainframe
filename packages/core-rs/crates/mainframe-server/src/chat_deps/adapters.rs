use super::*;

impl AdapterPort for DaemonChatDeps {
    fn get_tool_categories(&self, chat_id: &str) -> Option<ToolCategories> {
        let chat = match self.chats_get(chat_id) {
            Ok(chat) => chat?,
            Err(error) => {
                self.emit_storage_error(chat_id, error);
                return None;
            }
        };
        let layout = mainframe_chat::segments::SegmentStore::layout(self, chat_id);
        let adapters = segment_adapters(&chat.adapter_id, layout.as_ref());
        union_categories(adapters.iter().filter_map(|adapter_id| {
            self.adapters
                .get(adapter_id)
                .and_then(|a| a.get_tool_categories())
        }))
    }
    fn prepare_messages_for_client(
        &self,
        chat_id: &str,
        raw: &[ChatMessage],
        categories: Option<&ToolCategories>,
    ) -> Vec<DisplayMessage> {
        mainframe_display::display_pipeline::prepare_messages_with_decoders(
            raw,
            categories,
            self.display_decoders(chat_id).as_ref(),
        )
    }

    fn display_projector(&self, chat_id: &str) -> Box<dyn mainframe_display::DisplayProjector> {
        Box::new(
            mainframe_display::incremental::IncrementalProjector::with_decoders(
                self.display_decoders(chat_id),
            ),
        )
    }
    fn strip_command_tags(&self, text: &str) -> String {
        mainframe_display::ToolResultDecoders::strip_command_tags(
            &mainframe_display::decoders::MainframeDecoders,
            text,
        )
    }
    fn initial_transcript_path(
        &self,
        adapter_id: &str,
        session_id: &str,
        cwd: &str,
    ) -> Option<String> {
        self.adapters
            .get(adapter_id)?
            .initial_transcript_path(session_id, cwd)
    }
    fn prepare_session_spawn<'a>(
        &'a self,
        chat_id: &'a str,
        adapter_id: &'a str,
    ) -> BoxFuture<'a, Result<(), SeamError>> {
        Box::pin(async move {
            if adapter_id == "codex" {
                let owner = self.codex_owner_home.as_deref();
                crate::codex_home::prepare_spawn(&self.db, &self.data_dir, owner, chat_id).await?;
            }
            Ok(())
        })
    }

    fn create_session(
        &self,
        adapter_id: &str,
        mut options: SessionOptions,
    ) -> Option<Arc<dyn AdapterSession>> {
        let adapter = self.adapters.get(adapter_id)?;
        if adapter_id == "codex" {
            options.codex_home = self.session_codex_home(&options.mainframe_chat_id).ok()?;
        }
        Some(adapter.create_session(options))
    }
    fn create_plan_mode_handler(&self, adapter_id: &str) -> Option<Arc<dyn PlanModeActionHandler>> {
        self.adapters
            .get(adapter_id)
            .and_then(|adapter| adapter.create_plan_mode_handler())
    }
    fn scan_loaded_history<'a>(
        &'a self,
        chat_id: &'a str,
        canonical: Option<&'a [ChatMessage]>,
        files: Option<mainframe_adapter_api::CollectedHistoryFiles>,
    ) -> BoxFuture<'a, ()> {
        Box::pin(self.scan_history(chat_id, canonical, files))
    }
    fn resolve_tuning<'a>(
        &'a self,
        chat_id: &'a str,
        model: Option<&'a str>,
    ) -> BoxFuture<'a, Option<ResolvedTuning>> {
        Box::pin(async move {
            let mut chat = self.stored_chat(chat_id)?;
            loop {
                let tuning = self.tuning_of(&chat, model).await;
                // Reading the CLI configuration takes a while; a choice made meanwhile wins.
                let latest = self.stored_chat(chat_id)?;
                if tuning_inputs(&latest) == tuning_inputs(&chat) {
                    return Some(tuning);
                }
                chat = latest;
            }
        })
    }
    fn generate_title<'a>(
        &'a self,
        adapter_id: &'a str,
        content: &'a str,
        binary: &'a str,
    ) -> BoxFuture<'a, Option<String>> {
        // Route to the owning adapter's `generate_title`; an unregistered
        // adapter id and an adapter error are logged separately so an operator
        // can tell the two apart.
        let Some(adapter) = self.adapters.get(adapter_id) else {
            tracing::warn!(
                adapter_id,
                reason = "unknown_adapter",
                "title generation skipped"
            );
            return Box::pin(async { None });
        };
        let content = content.to_string();
        let binary = binary.to_string();
        let adapter_id = adapter_id.to_string();
        Box::pin(async move {
            match adapter.generate_title(content, binary).await {
                Ok(title) => title,
                Err(err) => {
                    tracing::warn!(error = %err, adapter_id, reason = "adapter_error", "title generation failed");
                    None
                }
            }
        })
    }
    fn locate_transcript<'a>(
        &'a self,
        chat_id: &'a str,
        adapter_id: &'a str,
        session_id: &'a str,
        project_path: &'a str,
        session_file_path: Option<&'a str>,
    ) -> BoxFuture<'a, Option<mainframe_types::transcript::TranscriptLocation>> {
        let adapter = self.adapters.get(adapter_id);
        let (session_id, project_path) = (session_id.to_string(), project_path.to_string());
        let session_file_path = session_file_path.map(str::to_string);
        Box::pin(async move {
            let Some(adapter) = adapter else {
                tracing::warn!(adapter_id, "no adapter registered");
                return None;
            };
            let codex_home = self.lookup_codex_home(adapter_id, chat_id).ok()?;
            match adapter
                .locate_transcript(session_id, project_path, session_file_path, codex_home)
                .await
            {
                Ok(location) => location,
                Err(err) => {
                    tracing::warn!(error = %err, adapter_id, "transcript lookup failed");
                    None
                }
            }
        })
    }
    fn adapter_supports_no_persistence(&self, adapter_id: &str) -> bool {
        self.adapters
            .get(adapter_id)
            .is_some_and(|adapter| adapter.capabilities().no_persistence)
    }
    fn on_provider_quota(&self, adapter_id: &str, quota: ProviderQuota) {
        // Folds in with the adapter's registered push mode: Claude sparse-merges,
        // Codex replaces. `ingest` persists + fans out `provider.quota.updated` itself.
        self.quota.ingest_push(adapter_id, quota);
    }
    fn adapter_fork_info(&self, adapter_id: &str) -> AdapterForkInfo {
        match self.adapters.get(adapter_id) {
            Some(adapter) => AdapterForkInfo {
                name: adapter.name().to_string(),
                fork: adapter.capabilities().fork,
                unavailable_reason: adapter.fork_unavailable_reason(),
            },
            None => AdapterForkInfo {
                name: adapter_id.to_string(),
                fork: false,
                unavailable_reason: None,
            },
        }
    }
    fn pin_fork_point<'a>(
        &'a self,
        chat_id: &'a str,
        adapter_id: &'a str,
        mut request: ForkPinRequest,
    ) -> BoxFuture<'a, Result<mainframe_types::adapter::ForkSource, ForkPinError>> {
        let adapter = self.adapters.get(adapter_id);
        Box::pin(async move {
            let Some(adapter) = adapter else {
                return Err(ForkPinError::Unsupported);
            };
            request.codex_home = self
                .lookup_codex_home(adapter_id, chat_id)
                .map_err(|error| ForkPinError::Failed(error.to_string()))?;
            adapter.pin_fork_point(request).await
        })
    }
    fn unarchive_native_session<'a>(
        &'a self,
        chat_id: &'a str,
        adapter_id: &'a str,
        session_id: &'a str,
        cwd: &'a str,
    ) -> BoxFuture<'a, Result<(), mainframe_adapter_api::AdapterError>> {
        let adapter = self.adapters.get(adapter_id);
        Box::pin(async move {
            let Some(adapter) = adapter else {
                return Err(mainframe_adapter_api::AdapterError::Unsupported(
                    "unarchive a session",
                ));
            };
            let codex_home = self
                .lookup_codex_home(adapter_id, chat_id)
                .map_err(|error| AdapterError::Message(error.to_string()))?;
            adapter
                .unarchive_native_session(session_id.to_string(), cwd.to_string(), codex_home)
                .await
        })
    }
    fn adapter_info(&self, adapter_id: &str) -> Option<mainframe_types::adapter::AdapterInfo> {
        self.adapters
            .get_snapshots()
            .into_iter()
            .find(|info| info.id == adapter_id)
    }
}

/// Everything on a chat row its resolved tuning depends on.
fn tuning_inputs(chat: &Chat) -> impl PartialEq + '_ {
    let Chat {
        adapter_id,
        model,
        tuning,
        project_id,
        worktree_path,
        scratch_path,
        ..
    } = chat;
    let place = (project_id, worktree_path, scratch_path);
    (adapter_id, model, tuning, place)
}

impl DaemonChatDeps {
    fn stored_chat(&self, chat_id: &str) -> Option<Chat> {
        self.chats_get(chat_id).unwrap_or_else(|error| {
            self.emit_storage_error(chat_id, error);
            None
        })
    }

    async fn tuning_of(&self, chat: &Chat, model: Option<&str>) -> ResolvedTuning {
        let models = match self.adapters.get(&chat.adapter_id) {
            Some(adapter) => match adapter.catalog() {
                catalog if catalog.is_empty() => adapter
                    .refresh_catalog(None)
                    .await
                    .inspect_err(|error| tracing::warn!(%error, "tuning catalog refresh failed"))
                    .unwrap_or_default()
                    .unwrap_or_default(),
                catalog => catalog,
            },
            None => Vec::new(),
        };
        let place = crate::cli_defaults::Place::of(chat);
        let cli = crate::cli_defaults::read(&self.db, &self.adapters, &chat.adapter_id, place);
        resolve_tuning_for_chat(chat, model, &self.db, &models, cli).await
    }

    fn display_decoders(&self, chat_id: &str) -> Arc<dyn mainframe_display::ToolResultDecoders> {
        let layout = mainframe_chat::segments::SegmentStore::layout(self, chat_id);
        let initial = layout
            .as_ref()
            .and_then(|layout| {
                layout
                    .segments
                    .first()
                    .and_then(|s| layout.native(&s.native_session_ref))
            })
            .map(|native| native.adapter_id.clone())
            .or_else(|| match self.chats_get(chat_id) {
                Ok(chat) => chat.map(|chat| chat.adapter_id),
                Err(error) => {
                    self.emit_storage_error(chat_id, error);
                    None
                }
            })
            .unwrap_or_default();
        decoder_set(&self.adapters, initial)
    }
}

pub(super) fn decoder_set(
    adapters: &AdapterRegistry,
    initial: String,
) -> Arc<dyn mainframe_display::ToolResultDecoders> {
    Arc::new(mainframe_display::decoders::DecoderSet::new(
        initial,
        adapters
            .get_all()
            .iter()
            .map(|adapter| (adapter.id().to_string(), adapter.display_decoders()))
            .collect(),
    ))
}
