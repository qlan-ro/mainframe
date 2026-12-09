use super::*;
use serde_json::json;

#[test]
fn malformed_frames_fail_to_decode() {
    let request = json!({ "jsonrpc": "1.0", "id": 1, "method": "initialize" });
    assert!(serde_json::from_value::<JsonRpcRequest>(request).is_err());
    let notification = json!({ "jsonrpc": "2", "method": "session/cancel" });
    assert!(serde_json::from_value::<JsonRpcNotification>(notification).is_err());
    for (case, response) in [
        (
            "old version",
            json!({ "jsonrpc": "1.0", "id": 1, "result": {} }),
        ),
        (
            "both outcomes",
            json!({ "jsonrpc": "2.0", "id": 1, "result": {}, "error": { "code": 1, "message": "x" } }),
        ),
        (
            "null error",
            json!({ "jsonrpc": "2.0", "id": 1, "result": 42, "error": null }),
        ),
        ("neither outcome", json!({ "jsonrpc": "2.0", "id": 1 })),
    ] {
        assert!(
            serde_json::from_value::<JsonRpcResponse>(response).is_err(),
            "{case}"
        );
    }
}

#[test]
fn response_decodes_result_including_null_and_error() {
    let ok: JsonRpcResponse =
        serde_json::from_value(json!({ "jsonrpc": "2.0", "id": 1, "result": null })).unwrap();
    assert_eq!(
        ok.outcome,
        JsonRpcOutcome::Result {
            result: Value::Null
        }
    );
    assert_eq!(ok.id, Some(RequestId::Number(1)));

    let err: JsonRpcResponse = serde_json::from_value(json!({
        "jsonrpc": "2.0", "id": "a", "error": { "code": -32601, "message": "no" }
    }))
    .unwrap();
    let error = JsonRpcErrorObject {
        code: error_codes::METHOD_NOT_FOUND,
        message: "no".into(),
        data: None,
    };
    assert_eq!(err.outcome, JsonRpcOutcome::Error { error });
}
