use super::*;
use serde_json::json;

#[test]
fn frames_with_another_version_fail_to_decode() {
    let request = json!({ "jsonrpc": "1.0", "id": 1, "method": "initialize" });
    assert!(serde_json::from_value::<JsonRpcRequest>(request).is_err());
    let notification = json!({ "jsonrpc": "2", "method": "session/cancel" });
    assert!(serde_json::from_value::<JsonRpcNotification>(notification).is_err());
    let response = json!({ "jsonrpc": "1.0", "id": 1, "result": {} });
    assert!(serde_json::from_value::<JsonRpcResponse>(response).is_err());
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
    assert_eq!(
        err.outcome,
        JsonRpcOutcome::Error {
            error: JsonRpcErrorObject {
                code: error_codes::METHOD_NOT_FOUND,
                message: "no".into(),
                data: None,
            }
        }
    );
}

#[test]
fn response_with_both_or_neither_outcome_fails_to_decode() {
    let both = json!({
        "jsonrpc": "2.0", "id": 1, "result": {}, "error": { "code": 1, "message": "x" }
    });
    assert!(serde_json::from_value::<JsonRpcResponse>(both).is_err());
    let null_error = json!({ "jsonrpc": "2.0", "id": 1, "result": 42, "error": null });
    assert!(serde_json::from_value::<JsonRpcResponse>(null_error).is_err());
    let neither = json!({ "jsonrpc": "2.0", "id": 1 });
    assert!(serde_json::from_value::<JsonRpcResponse>(neither).is_err());
}

#[test]
fn response_serializes_one_outcome_key() {
    let response = JsonRpcResponse {
        jsonrpc: JSONRPC_VERSION.into(),
        id: Some(RequestId::Number(7)),
        outcome: JsonRpcOutcome::Result {
            result: json!({ "ok": true }),
        },
    };
    assert_eq!(
        serde_json::to_value(&response).unwrap(),
        json!({ "jsonrpc": "2.0", "id": 7, "result": { "ok": true } })
    );
}
