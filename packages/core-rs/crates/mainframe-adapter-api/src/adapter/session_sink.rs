use super::*;

/// The callback surface a live session drives. Every method is synchronous
/// (see the module doc). `Send + Sync` so the session's stdout reader task can
/// own an `Arc<dyn SessionSink>`.
pub trait SessionSink: Send + Sync {
    fn on_compact_with_metadata(&self, metadata: mainframe_types::compaction::CompactionMetadata) {
        self.on_compact(metadata.vendor_id.as_deref());
    }
    fn on_maintenance_result(
        &self,
        _request: mainframe_types::compaction::NativeCompactionRequest,
        _result: SessionResult,
    ) {
    }

    fn on_message_with_presentation(
        &self,
        content: Vec<MessageContent>,
        metadata: Option<MessageMetadata>,
        _presentation: mainframe_types::transcript_presentation::TranscriptPresentation,
    ) {
        self.on_message(content, metadata);
    }

    fn on_message_partial_with_presentation(
        &self,
        api_message_id: &str,
        content: Vec<MessageContent>,
        _metadata: Option<MessageMetadata>,
        _presentation: mainframe_types::transcript_presentation::TranscriptPresentation,
    ) {
        self.on_message_partial(api_message_id, content);
    }

    fn on_presentation_update(
        &self,
        _presentation: mainframe_types::transcript_presentation::PresentationUpdate,
    ) {
    }

    /// What is known of a sub-agent the session launched (status, duration,
    /// tokens, its native agent id), keyed by the launching call: the same
    /// facts history stamps on a reopened card (`subagentFacts`), so a card
    /// reads the same live and reopened (#467).
    fn on_subagent_facts(&self, _tool_use_id: &str, _facts: serde_json::Value) {}
    fn on_effective_permission_mode(&self, _auto_refused: bool) {}

    fn on_init(&self, session_id: &str);
    fn on_message(&self, content: Vec<MessageContent>, metadata: Option<MessageMetadata>);
    /// `vendor_id` mirrors `on_message`'s `MessageMetadata::vendor_id` — the
    /// adapter's own stable id for this tool-result entry, used as the
    /// `ChatMessage.id` in place of a minted nanoid.
    fn on_tool_result(&self, content: Vec<MessageContent>, vendor_id: Option<String>);
    fn on_permission(&self, request: ControlRequest);
    /// A request from `agent`, which runs apart from the turn and outlives it, for an
    /// adapter that shows none of that agent's calls.
    fn on_background_permission(&self, request: ControlRequest, _agent: &str) {
        self.on_permission(request);
    }
    /// The CLI withdrew a control request it already sent
    /// (`control_cancel_request`). Implementations remove the named pending
    /// permission and must never treat it as an answer. Default no-op: adapters
    /// whose CLI has no cancel frame need not implement it.
    fn on_permission_cancelled(&self, _request_id: &str) {}
    fn on_result(&self, data: SessionResult);
    /// A turn that ended with a plan, which `plan` asks the person about. Nothing
    /// queued may start a turn before they answer.
    fn on_result_with_plan(&self, data: SessionResult, plan: ControlRequest) {
        self.on_result(data);
        self.on_permission(plan);
    }
    fn on_exit(&self, code: Option<i32>);
    fn on_force_stopping(&self) {}
    fn on_error(&self, error: AdapterError);
    /// `vendor_id` is the adapter's stable id for the compaction transcript
    /// entry (Claude's JSONL `uuid`, Codex's `contextCompaction` item id) —
    /// `None` only for a path with no id available (Codex's deprecated
    /// `thread/compacted` notification). Threaded through so the pill's live
    /// id matches what history reconstruction would assign it.
    fn on_compact(&self, vendor_id: Option<&str>);
    fn on_compact_start(&self);
    /// Progress ended without evidence of a transcript boundary.
    fn on_compact_reset(&self) {}
    fn on_context_usage(&self, usage: ContextUsage);
    fn on_plan_file(&self, file_path: &str);
    fn on_skill_file(&self, entry: SkillFileEntry);
    fn on_queued_processed(&self, uuid: &str);
    /// The provider's work settled, so a held queued prompt may go out now.
    fn on_quiescent(&self) {}
    fn on_todo_update(&self, todos: Vec<TodoItem>);
    fn on_pr_detected(&self, pr: DetectedPr);
    /// CLI-synthesized feedback text (e.g. unknown-command errors).
    fn on_cli_message(&self, text: &str);
    /// Transient provider or session information, shown live and never replayed.
    /// Never for errors the user must act on.
    fn on_notice(&self, _notice: mainframe_types::acp::update::Notice) {}
    fn on_stop_hook_status(&self, _status: Option<&str>) {}
    /// A skill was loaded via slash-command; render a collapsible card.
    fn on_skill_loaded(&self, entry: LoadedSkill);
    /// Inline content blocks from a subagent stream event; each block's
    /// `parentToolUseId` must already equal `parent_tool_use_id`. Implementations
    /// no-op silently if it matches no known tool_use block.
    fn on_subagent_child(&self, parent_tool_use_id: &str, blocks: Vec<MessageContent>);

    fn on_subagent_record(
        &self,
        parent: &str,
        _uuid: &str,
        _is_user: bool,
        blocks: Vec<MessageContent>,
    ) {
        self.on_subagent_child(parent, blocks);
    }
    /// Non-fatal advisory — optional, default no-op.
    fn on_trust_required(&self, _project_path: &str) {}
    /// The full set of slash commands the runtime now offers; replaces the last.
    fn on_available_commands(&self, _commands: Vec<mainframe_types::command::ProviderCommand>) {}
    /// Account-wide provider plan quota — optional, default no-op; carries no
    /// chatId, like `on_context_usage`.
    fn on_provider_quota(&self, _adapter_id: &str, _quota: ProviderQuota) {}
    /// Claude's `PushNotification` tool call, forwarded raw; the sink owns
    /// trimming, truncation and dedupe. Default no-op: adapters
    /// with no such tool need not implement it.
    fn on_attention_request(&self, _message: &str) {}
    /// The CLI retried an API call after a transient error (Claude's
    /// `system`/`api_error` transcript entry — see
    /// `docs/research/adapters/claude/CLAUDE-JSONL-SCHEMA.md`'s `api_error`
    /// section). `reason` is the adapter's raw error text, not a categorized
    /// taxonomy. Default no-op: adapters with no retry-reporting event need not
    /// implement it.
    fn on_api_retry(&self, _attempt: i64, _reason: Option<String>) {}
    /// A tool call finished publishing the artifact at `url` (a claude.ai artifact
    /// link), from the session or one of its subagents. Default no-op: adapters
    /// without artifacts need not implement it.
    fn on_artifact_published(&self, _url: &str) {}
    /// The in-flight assistant message's partial content, re-sent accumulated
    /// on every call (Claude's `--include-partial-messages` stream deltas).
    /// `api_message_id` is the provider
    /// message id (`message_start`'s `message.id`) — the one vendor identifier
    /// known before the block completes, and the id `on_message` will carry as
    /// `vendor_id` for that message's first completed block, so a sink can
    /// anchor partial content to the item the completed message becomes.
    /// Default no-op: adapters without partial streaming need not implement it.
    fn on_message_partial(&self, _api_message_id: &str, _content: Vec<MessageContent>) {}
    /// A partial of a message whose `MessageMetadata::turn_group` will be `turn_group`.
    fn on_message_partial_in_group(
        &self,
        api_message_id: &str,
        content: Vec<MessageContent>,
        _turn_group: &str,
    ) {
        self.on_message_partial(api_message_id, content);
    }
}

#[cfg(test)]
#[path = "session_sink_tests.rs"]
mod tests;
