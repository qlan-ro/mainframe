//! The stdout trace line carries frame metadata, never the frame itself.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

mod log_capture;

use mainframe_adapter_api::test_support::NullSink;
use mainframe_adapter_claude::events::handle_stdout;

#[test]
fn stdout_trace_records_frame_metadata_without_payload() {
    let fields = log_capture::install();
    let session = log_capture::session_in("/tmp");
    let frame = r#"{"type":"system","subtype":"status","text":"secret frame contents"}"#;
    handle_stdout(&session, format!("{frame}\n").as_bytes(), &NullSink);

    let events = fields.lock().unwrap();
    let trace = events
        .iter()
        .find(|event| event.iter().any(|(_, value)| value == "stream-json line"))
        .expect("stdout trace line");
    let value = |name| log_capture::value(trace, name);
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
