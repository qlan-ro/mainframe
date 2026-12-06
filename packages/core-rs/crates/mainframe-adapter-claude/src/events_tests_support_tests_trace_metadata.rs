use super::*;

use tracing::{Event, Metadata, Subscriber, span};

#[derive(Default)]
struct TraceCapture(Arc<Mutex<Vec<Vec<&'static str>>>>);

impl Subscriber for TraceCapture {
    fn enabled(&self, metadata: &Metadata<'_>) -> bool {
        *metadata.level() == tracing::Level::TRACE
    }

    fn new_span(&self, _: &span::Attributes<'_>) -> span::Id {
        span::Id::from_u64(1)
    }

    fn record(&self, _: &span::Id, _: &span::Record<'_>) {}
    fn record_follows_from(&self, _: &span::Id, _: &span::Id) {}
    fn enter(&self, _: &span::Id) {}
    fn exit(&self, _: &span::Id) {}

    fn event(&self, event: &Event<'_>) {
        self.0
            .lock_recover()
            .push(event.fields().map(|field| field.name()).collect());
    }
}

#[test]
fn stdout_trace_records_frame_metadata_without_payload() {
    let capture = TraceCapture::default();
    let fields = capture.0.clone();
    let s = session();
    tracing::subscriber::with_default(capture, || {
        feed(
            &s,
            &RecordingSink::default(),
            serde_json::json!({
                "type": "system", "subtype": "status", "text": "frame contents"
            }),
        );
    });
    let fields = fields.lock_recover();
    assert!(fields.iter().any(|event| event.contains(&"bytes")
        && event.contains(&"event_type")
        && event.contains(&"subtype")));
    assert!(!fields.iter().any(|event| event.contains(&"line")));
}
