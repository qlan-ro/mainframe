//! The stdout trace line carries frame metadata, never the frame itself.
//! It runs in its own binary: tracing caches callsite interest process-wide,
//! so a capturing subscriber races other tests' subscribers.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use std::sync::{Arc, Mutex};

use mainframe_adapter_api::test_support::NullSink;
use mainframe_adapter_claude::{events::handle_stdout, session::ClaudeSession};
use mainframe_types::adapter::SessionOptions;
use tracing::field::{Field, Visit};
use tracing::span;
use tracing::{Event, Metadata, Subscriber};

type Fields = Arc<Mutex<Vec<Vec<(String, String)>>>>;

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

#[test]
fn stdout_trace_records_frame_metadata_without_payload() {
    let fields: Fields = Arc::default();
    tracing::subscriber::set_global_default(TraceCapture(fields.clone())).unwrap();
    let session = ClaudeSession::new(
        SessionOptions {
            codex_home: None,
            project_path: "/tmp".into(),
            chat_id: None,
            mainframe_chat_id: "chat".into(),
            session_file_path: None,
            fork_source: None,
        },
        None,
        Arc::new(mainframe_background_tasks::tracker::BackgroundTaskTracker::new()),
        Arc::new(mainframe_claude_workflows::store::ClaudeWorkflowStore::new()),
        mainframe_runtime::ResolvedPath::from_value("/usr/bin:/bin"),
    );
    let frame = r#"{"type":"system","subtype":"status","text":"secret frame contents"}"#;
    handle_stdout(&session, format!("{frame}\n").as_bytes(), &NullSink);

    let events = fields.lock().unwrap();
    let trace = events
        .iter()
        .find(|event| event.iter().any(|(_, value)| value == "stream-json line"))
        .expect("stdout trace line");
    let value = |name: &str| {
        trace
            .iter()
            .find(|(field, _)| field == name)
            .map(|(_, value)| value.as_str())
    };
    assert_eq!(value("event_type"), Some("\"system\""));
    assert_eq!(value("subtype"), Some("\"status\""));
    assert_eq!(value("bytes"), Some(frame.len().to_string().as_str()));
    assert!(
        !events
            .iter()
            .flatten()
            .any(|(_, value)| value.contains("secret frame contents"))
    );
}
