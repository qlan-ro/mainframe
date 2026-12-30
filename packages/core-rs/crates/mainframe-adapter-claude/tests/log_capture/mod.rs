//! Every log event of the process. Tracing caches callsites, so each user is its own binary.

use std::sync::{Arc, Mutex};

use mainframe_adapter_claude::session::ClaudeSession;
use mainframe_types::adapter::SessionOptions;
use tracing::field::{Field, Visit};
use tracing::{Event, Metadata, Subscriber, span};

pub type Fields = Arc<Mutex<Vec<Vec<(String, String)>>>>;

struct TraceCapture(Fields);

struct Collect(Vec<(String, String)>);

impl Visit for Collect {
    fn record_debug(&mut self, field: &Field, value: &dyn std::fmt::Debug) {
        self.0.push((field.name().to_owned(), format!("{value:?}")));
    }
}

impl Subscriber for TraceCapture {
    fn enabled(&self, _: &Metadata<'_>) -> bool {
        true
    }
    fn new_span(&self, _: &span::Attributes<'_>) -> span::Id {
        span::Id::from_u64(1)
    }
    fn record(&self, _: &span::Id, _: &span::Record<'_>) {}
    fn record_follows_from(&self, _: &span::Id, _: &span::Id) {}
    fn enter(&self, _: &span::Id) {}
    fn exit(&self, _: &span::Id) {}
    fn event(&self, event: &Event<'_>) {
        let mut collect = Collect(Vec::new());
        event.record(&mut collect);
        self.0.lock().unwrap().push(collect.0);
    }
}

pub fn install() -> Fields {
    let fields = Fields::default();
    tracing::subscriber::set_global_default(TraceCapture(fields.clone())).unwrap();
    fields
}

pub fn session_in(project_path: &str) -> Arc<ClaudeSession> {
    let session = Arc::new(ClaudeSession::new(
        SessionOptions {
            codex_home: None,
            project_path: project_path.into(),
            chat_id: None,
            mainframe_chat_id: "chat".into(),
            session_file_path: None,
            fork_source: None,
        },
        None,
        Arc::new(mainframe_background_tasks::tracker::BackgroundTaskTracker::new()),
        Arc::new(mainframe_claude_workflows::store::ClaudeWorkflowStore::new()),
        mainframe_runtime::ResolvedPath::from_value("/usr/bin:/bin"),
    ));
    session.init_weak();
    session
}

/// The value of `name` in one captured event.
pub fn value<'a>(event: &'a [(String, String)], name: &str) -> Option<&'a str> {
    let field = event.iter().find(|(field, _)| field == name);
    field.map(|(_, value)| value.as_str())
}
