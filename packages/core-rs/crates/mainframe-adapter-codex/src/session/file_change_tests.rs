use super::test_support::{Drawn, handlers, session};
use super::*;

#[test]
fn a_file_change_approval_carries_the_changes_of_its_item() {
    let session = session();
    let sink = Arc::new(Drawn::default());
    *session.sink.lock().unwrap() = sink.clone();
    let handlers = handlers(&session);
    let changes = json!([{
        "path": "/tmp/a.rs", "kind": {"type": "update"}, "diff": "@@ -1 +1 @@\n-old\n+new\n",
    }]);
    let item =
        json!({"type":"fileChange","id":"edit","status":"inProgress","changes":changes.clone()});
    (handlers.on_notification)(
        "item/started".into(),
        json!({"threadId":"thread","turnId":"turn","item":item}),
    );

    // Codex asks again for the same item when the sandbox refuses the first try.
    for id in [7, 8] {
        (handlers.on_request)(
            "item/fileChange/requestApproval".into(),
            json!({"threadId":"thread","turnId":"turn","itemId":"edit","reason":"outside the project"}),
            crate::types::RequestId::Number(id),
        );
    }

    let permissions = sink.permissions.lock().unwrap();
    assert_eq!(permissions.len(), 2);
    for request in permissions.iter() {
        assert_eq!(request.input["changes"], changes);
        assert_eq!(request.input["reason"], "outside the project");
    }
}
