use mainframe_types::acp::jsonrpc::JsonRpcOutcome;
use serde_json::{Value, json};

use super::*;

#[tokio::test]
async fn an_absent_or_null_cursor_sends_only_the_current_state() {
    let port = FakePort {
        messages: vec![dmsg("dmsg_1", vec![text("hello")])],
        ..FakePort::default()
    };
    for cursor in [None, Some(Value::Null)] {
        let (response, replay) = dispatch_resume(resume_request(cursor), &port, None).await;
        assert!(matches!(
            replay.updates.as_slice(),
            [SessionUpdate::StateUpdate(WireSessionState::Idle(_))]
        ));
        assert_eq!(
            replay.items.len(),
            1,
            "live diffs still start from the snapshot"
        );
        let JsonRpcOutcome::Result { result } = response.outcome else {
            panic!("expected a result");
        };
        assert_eq!(
            result["_meta"][MAINFRAME_META_NAMESPACE],
            json!({ "itemCount": 0 })
        );
    }
}

#[tokio::test]
async fn an_unsupported_cursor_is_invalid_params_without_a_replay() {
    let port = FakePort {
        messages: vec![dmsg("dmsg_1", vec![text("hello")])],
        ..FakePort::default()
    };
    let cursors = [
        json!({ "type": "item", "itemId": "dmsg_1" }),
        json!({ "type": "_mainframe.dev/item" }),
        json!({ "type": "not-a-real-cursor-type" }),
        json!("start"),
    ];
    for cursor in cursors {
        let (response, replay) = dispatch_resume(resume_request(Some(cursor)), &port, None).await;
        let JsonRpcOutcome::Error { error } = response.outcome else {
            panic!("expected an error");
        };
        assert_eq!(error.code, -32602);
        assert!(replay.updates.is_empty());
    }
}
