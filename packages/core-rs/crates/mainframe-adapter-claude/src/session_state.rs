use super::*;
pub struct ActiveTask {
    pub(crate) completed: bool,
    pub task_type: String,
    pub command: Option<String>,
    pub(crate) original_parent: Option<String>,
    pub(crate) tool_use_id: Option<String>,
}
pub(crate) fn child_call<'a>(
    tasks: &'a HashMap<String, ActiveTask>,
    event: &Value,
    parent: &'a str,
) -> &'a str {
    // Claude child envelopes have no round ID when an agent and original parent are reused.
    event
        .get("agent_id")
        .and_then(Value::as_str)
        .and_then(|id| tasks.get(id))
        .filter(|task| task.original_parent.as_deref() == Some(parent))
        .and_then(|task| task.tool_use_id.as_deref())
        .unwrap_or(parent)
}

/// A child record's blocks under `parent`, with the record's identity and
/// role when stdout names it: the launch round's as a resumed round's, so a
/// child's prompt and the task results handed to it read as its user records
/// (#467).
pub(crate) fn emit_child(
    sink: &dyn mainframe_adapter_api::SessionSink,
    event: &Value,
    parent: &str,
    blocks: Vec<mainframe_types::chat::MessageContent>,
) {
    if let Some(uuid) = event["uuid"].as_str().filter(|id| !id.is_empty()) {
        sink.on_subagent_record(parent, uuid, event["type"] == "user", blocks);
    } else {
        sink.on_subagent_child(parent, blocks);
    }
}

pub(super) struct SharedSurface {
    pub(super) pid: AtomicU32,
    pub(super) status: AtomicU8,
    pub(super) last_activity_ms: AtomicI64,
    pub(super) endpoint: AtomicBool,
}

impl SharedSurface {
    pub(super) fn starting() -> Self {
        Self {
            pid: AtomicU32::new(0),
            status: AtomicU8::new(status_to_u8(AdapterProcessStatus::Starting)),
            last_activity_ms: AtomicI64::new(now_ms()),
            endpoint: AtomicBool::new(false),
        }
    }
}

pub(super) fn status_to_u8(s: AdapterProcessStatus) -> u8 {
    match s {
        AdapterProcessStatus::Starting => 0,
        AdapterProcessStatus::Ready => 1,
        AdapterProcessStatus::Running => 2,
        AdapterProcessStatus::Stopped => 3,
        AdapterProcessStatus::Error => 4,
    }
}
pub(super) fn u8_to_status(v: u8) -> AdapterProcessStatus {
    match v {
        1 => AdapterProcessStatus::Ready,
        2 => AdapterProcessStatus::Running,
        3 => AdapterProcessStatus::Stopped,
        4 => AdapterProcessStatus::Error,
        _ => AdapterProcessStatus::Starting,
    }
}

pub(super) use mainframe_types::time::now_ms;
pub struct ClaudeSessionState {
    pub(crate) presentation: crate::transcript_presentation::ClaudePresentation,
    pub(crate) agent_facts: crate::live_agent_facts::LiveAgentFacts,
    pub chat_id: String,
    pub mainframe_chat_id: String,
    pub real_project_path: String,
    pub buffer: Vec<u8>,
    pub last_assistant_usage: Option<MessageUsage>,
    pub(crate) rejection_stop: crate::tool_denial::RejectionStop,
    pub child: Option<ChildHandle>,
    pub(crate) compacting: super::CompactionProgress,
    /// The plan limit that refused a request of this turn.
    pub(crate) limit_reached: Option<mainframe_types::stopped::LimitReached>,
    pub active_stop_hooks: std::collections::BTreeMap<String, String>,
    pub active_tasks: HashMap<String, ActiveTask>,
    pub interrupt_timer: Option<tokio::task::JoinHandle<()>>,
    pub skill_path_cache: HashMap<String, String>,
    pub task_v2_events: Vec<Value>,
    /// The last todo list published from `task_v2_events` had items.
    pub task_v2_list_shown: bool,
    pub task_events: ClaudeTaskEvents,
    pub partial: crate::partial_stream::PartialMessageState,
    pub seen_api_message_ids: std::collections::HashSet<String>,
    pub(crate) calls: crate::computer_results::ToolCalls,
}

impl ClaudeSessionState {
    pub(super) fn new(options: &SessionOptions, task_events: ClaudeTaskEvents) -> Self {
        Self {
            chat_id: options.chat_id.clone().unwrap_or_default(),
            mainframe_chat_id: options.mainframe_chat_id.clone(),
            real_project_path: options.project_path.clone(),
            buffer: Vec::new(),
            last_assistant_usage: None,
            rejection_stop: Default::default(),
            child: None,
            compacting: Default::default(),
            limit_reached: None,
            active_stop_hooks: Default::default(),
            active_tasks: HashMap::new(),
            interrupt_timer: None,
            skill_path_cache: HashMap::new(),
            task_v2_events: Vec::new(),
            task_v2_list_shown: false,
            task_events,
            partial: crate::partial_stream::PartialMessageState::default(),
            seen_api_message_ids: std::collections::HashSet::new(),
            calls: Default::default(),
            presentation: Default::default(),
            agent_facts: Default::default(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn resumed_child_targets_current_call_while_task_is_active() {
        let mut tasks = HashMap::from([(
            "agent".into(),
            ActiveTask {
                completed: false,
                task_type: "local_agent".into(),
                command: None,
                original_parent: Some("launch".into()),
                tool_use_id: Some("resume".into()),
            },
        )]);
        for kind in ["assistant", "user"] {
            let child = json!({"type": kind, "agent_id": "agent", "parent_tool_use_id": "launch"});
            assert_eq!(child_call(&tasks, &child, "launch"), "resume");
        }
        assert_eq!(
            child_call(&tasks, &json!({"agent_id": "other"}), "other-call"),
            "other-call"
        );
        tasks.remove("agent");
        assert_eq!(
            child_call(&tasks, &json!({"agent_id": "agent"}), "launch"),
            "launch"
        );
    }
}
