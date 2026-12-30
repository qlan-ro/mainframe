//! A Codex session with no process behind it, and a sink that keeps what it
//! draws.
use super::*;
use crate::session_state::SubAgentCard;
use mainframe_adapter_api::ControlRequest;
use mainframe_types::adapter::MessageMetadata;
use mainframe_types::chat::MessageContent;
use mainframe_types::transcript_presentation::{PresentationUpdate, TranscriptPresentation};
use tokio::sync::mpsc;

pub(super) fn session() -> CodexSession {
    CodexSession::new(
        SessionOptions {
            codex_home: None,
            project_path: "/tmp".into(),
            chat_id: None,
            mainframe_chat_id: "chat".into(),
            session_file_path: None,
            fork_source: None,
        },
        None,
        ResolvedPath::from_value("/usr/bin:/bin"),
        Arc::new(BackgroundTaskTracker::new()),
    )
}

/// The handlers a spawn gives the app-server's client, feeding `session.sink`.
pub(super) fn handlers(session: &CodexSession) -> JsonRpcHandlers {
    let sink = session.sink.lock().unwrap().clone();
    let approval = Arc::new(ApprovalHandler::new(sink));
    *session.approval_handler.lock().unwrap() = Some(approval.clone());
    session.build_handlers(approval)
}

/// `session()` with a thread and a model on an in-memory app-server: its
/// client, and the lines queued for it.
pub(super) fn connected() -> (CodexSession, Arc<JsonRpcClient>, mpsc::Receiver<Vec<u8>>) {
    let session = session();
    let (mut client, lines) = JsonRpcClient::test_transport();
    client.test_enable_write_filter();
    let client = Arc::new(client);
    *session.client.lock().unwrap() = Some(client.clone());
    session.state.lock().unwrap().thread_id = Some("thread".into());
    session.config.lock().unwrap().model = Some("gpt-5.5".into());
    (session, client, lines)
}

/// A helper of the session, on the thread `child`.
pub(super) fn open_child_card(session: &CodexSession) {
    let card = SubAgentCard {
        card_id: "call_1".into(),
        title: "Helper".into(),
        open: true,
        resolved: false,
        last_message: None,
    };
    let mut state = session.state.lock().unwrap();
    state.sub_agent_cards.insert("child".into(), card);
}

/// The line `call` queues while it still waits for its answer.
pub(super) async fn next_line<T: std::fmt::Debug>(
    call: std::pin::Pin<&mut impl Future<Output = T>>,
    lines: &mut mpsc::Receiver<Vec<u8>>,
) -> (Vec<u8>, Value) {
    let line = tokio::select! {
        early = call => panic!("finished before its line was queued: {early:?}"),
        line = lines.recv() => line.unwrap(),
    };
    let rpc = serde_json::from_slice(&line).unwrap();
    (line, rpc)
}

/// A drawn message: its vendor id, content and turn.
type DrawnMessage = (String, Vec<MessageContent>, Option<TranscriptPresentation>);

#[derive(Default)]
pub(super) struct Drawn {
    pub messages: Mutex<Vec<DrawnMessage>>,
    pub results: Mutex<Vec<(String, Vec<MessageContent>)>>,
    pub permissions: Mutex<Vec<ControlRequest>>,
    pub updates: Mutex<Vec<PresentationUpdate>>,
    /// Every presentation update's state, and `exit`, in order.
    pub events: Mutex<Vec<String>>,
}

impl SessionSink for Drawn {
    mainframe_adapter_api::forward_session_sink!(
        on_init,
        on_result,
        on_error,
        on_compact,
        on_compact_start,
        on_context_usage,
        on_plan_file,
        on_skill_file,
        on_queued_processed,
        on_todo_update,
        on_pr_detected,
        on_cli_message,
        on_skill_loaded,
        on_subagent_child
    );
    fn on_exit(&self, _code: Option<i32>) {
        self.events.lock().unwrap().push("exit".into());
    }
    fn on_message(&self, content: Vec<MessageContent>, meta: Option<MessageMetadata>) {
        let id = meta.and_then(|m| m.vendor_id).unwrap_or_default();
        self.messages.lock().unwrap().push((id, content, None));
    }
    fn on_message_with_presentation(
        &self,
        content: Vec<MessageContent>,
        meta: Option<MessageMetadata>,
        context: TranscriptPresentation,
    ) {
        let id = meta.and_then(|m| m.vendor_id).unwrap_or_default();
        let message = (id, content, Some(context));
        self.messages.lock().unwrap().push(message);
    }
    fn on_tool_result(&self, content: Vec<MessageContent>, vendor_id: Option<String>) {
        let result = (vendor_id.unwrap_or_default(), content);
        self.results.lock().unwrap().push(result);
    }
    fn on_permission(&self, request: ControlRequest) {
        self.permissions.lock().unwrap().push(request);
    }
    fn on_permission_cancelled(&self, request_id: &str) {
        let mut permissions = self.permissions.lock().unwrap();
        permissions.retain(|request| request.request_id != request_id);
    }
    fn on_presentation_update(&self, update: PresentationUpdate) {
        let state = format!("{:?}", update.presentation.state);
        self.events.lock().unwrap().push(state);
        self.updates.lock().unwrap().push(update);
    }
}
