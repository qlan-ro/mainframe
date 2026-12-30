use super::*;
use mainframe_types::adapter::AdapterCapabilities;

pub trait AdapterPort: Send + Sync {
    fn get_tool_categories(&self, chat_id: &str) -> Option<ToolCategories>;

    fn prepare_messages_for_client(
        &self,
        chat_id: &str,
        raw: &[ChatMessage],
        categories: Option<&ToolCategories>,
    ) -> Vec<DisplayMessage>;

    fn display_projector(&self, chat_id: &str) -> Box<dyn mainframe_display::DisplayProjector>;

    fn strip_command_tags(&self, text: &str) -> String;

    fn initial_transcript_path(
        &self,
        adapter_id: &str,
        session_id: &str,
        cwd: &str,
    ) -> Option<String>;

    fn prepare_session_spawn<'a>(
        &'a self,
        _chat_id: &'a str,
        _adapter_id: &'a str,
    ) -> BoxFuture<'a, Result<(), SeamError>> {
        Box::pin(async { Ok(()) })
    }

    fn create_session(
        &self,
        adapter_id: &str,
        options: mainframe_types::adapter::SessionOptions,
    ) -> Option<Arc<dyn AdapterSession>>;

    fn create_plan_mode_handler(&self, adapter_id: &str) -> Option<Arc<dyn PlanModeActionHandler>>;

    fn scan_loaded_history<'a>(
        &'a self,
        chat_id: &'a str,
        canonical: Option<&'a [ChatMessage]>,
        files: Option<mainframe_adapter_api::CollectedHistoryFiles>,
    ) -> BoxFuture<'a, ()>;

    /// `model` is what the session runs when the chat leaves its model open.
    fn resolve_tuning<'a>(
        &'a self,
        chat_id: &'a str,
        model: Option<&'a str>,
    ) -> BoxFuture<'a, Option<mainframe_types::chat::ResolvedTuning>>;

    fn generate_title<'a>(
        &'a self,
        adapter_id: &'a str,
        content: &'a str,
        binary: &'a str,
    ) -> BoxFuture<'a, Option<String>>;

    /// What the adapter's small model answers to `prompt`; `None` when it has none or it failed.
    fn write_short<'a>(
        &'a self,
        _adapter_id: &'a str,
        _prompt: &'a str,
        _binary: &'a str,
    ) -> BoxFuture<'a, Option<String>> {
        Box::pin(async { None })
    }

    fn on_provider_quota(&self, _adapter_id: &str, _quota: ProviderQuota) {}

    fn locate_transcript<'a>(
        &'a self,
        _chat_id: &'a str,
        adapter_id: &'a str,
        session_id: &'a str,
        project_path: &'a str,
        session_file_path: Option<&'a str>,
    ) -> BoxFuture<'a, Option<mainframe_types::transcript::TranscriptLocation>>;

    fn adapter_supports_no_persistence(&self, adapter_id: &str) -> bool;

    fn adapter_fork_info(&self, adapter_id: &str) -> AdapterForkInfo {
        AdapterForkInfo {
            name: adapter_id.to_string(),
            fork: false,
            unavailable_reason: None,
        }
    }

    fn pin_fork_point<'a>(
        &'a self,
        _chat_id: &'a str,
        adapter_id: &'a str,
        request: ForkPinRequest,
    ) -> BoxFuture<'a, Result<ForkSource, ForkPinError>> {
        let _ = (adapter_id, request);
        Box::pin(async { Err(ForkPinError::Unsupported) })
    }

    /// `Adapter::unarchive_native_session` on `adapter_id`'s adapter.
    fn unarchive_native_session<'a>(
        &'a self,
        _chat_id: &'a str,
        adapter_id: &'a str,
        session_id: &'a str,
        cwd: &'a str,
    ) -> BoxFuture<'a, Result<(), AdapterError>> {
        let _ = (adapter_id, session_id, cwd);
        Box::pin(async { Err(AdapterError::Unsupported("unarchive a session")) })
    }

    fn adapter_info(&self, adapter_id: &str) -> Option<mainframe_types::adapter::AdapterInfo> {
        let _ = adapter_id;
        None
    }

    fn adapter_capabilities(&self, adapter_id: &str) -> AdapterCapabilities {
        let info = self.adapter_info(adapter_id);
        info.map(|info| info.capabilities).unwrap_or_default()
    }

    fn orchestration_mcp_attached(&self, chat_id: &str) -> bool {
        let _ = chat_id;
        false
    }
}
