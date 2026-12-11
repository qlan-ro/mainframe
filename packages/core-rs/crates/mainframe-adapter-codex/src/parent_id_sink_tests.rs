use mainframe_adapter_api::SessionSink;
use mainframe_adapter_api::test_support::RecordingSink;
use std::sync::Arc;

use super::ParentIdSink;

/// A callback the wrapper forgets to forward is dropped in silence (#284).
#[test]
fn parent_id_sink_forwards_a_permission_cancellation() {
    let inner = Arc::new(RecordingSink::default());
    ParentIdSink::new(inner.clone(), "parent-1".into()).on_permission_cancelled("req_1");
    assert_eq!(*inner.cancelled.lock().unwrap(), ["req_1"]);
}
