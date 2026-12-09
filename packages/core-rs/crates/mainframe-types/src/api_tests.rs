use super::*;
use serde_json::{Value, json};

/// Strip the fixture-only `_provenance` / `_route` keys.
fn strip_meta(mut v: Value) -> Value {
    if let Some(obj) = v.as_object_mut() {
        obj.remove("_provenance");
        obj.remove("_route");
    }
    v
}

#[test]
fn empty_ok_does_not_swallow_error() {
    // {success:true} → Ok
    let ok = strip_meta(json!({
        "_provenance": "synthetic",
        "_route": "POST /api/chats/:id/archive",
        "success": true
    }));
    let parsed: ApiResponseEmpty = serde_json::from_value(ok.clone()).unwrap();
    assert!(matches!(parsed, ApiResponseEmpty::Ok(_)));
    assert_eq!(serde_json::to_value(&parsed).unwrap(), ok);

    // {success:false,error} must NOT match the empty-ok arm (deny_unknown_fields).
    let err = json!({ "success": false, "error": "nope" });
    let parsed: ApiResponseEmpty = serde_json::from_value(err.clone()).unwrap();
    assert!(matches!(parsed, ApiResponseEmpty::Err(_)));
    assert_eq!(serde_json::to_value(&parsed).unwrap(), err);
}

#[test]
fn success_that_contradicts_the_shape_fails_to_decode() {
    let ok_shape_failed = json!({ "success": false, "data": 1 });
    assert!(serde_json::from_value::<ApiResponse<i64>>(ok_shape_failed).is_err());
    let err_shape_succeeded = json!({ "success": true, "error": "nope" });
    assert!(serde_json::from_value::<ApiResponse<Value>>(err_shape_succeeded).is_err());
    let empty_failed = json!({ "success": false });
    assert!(serde_json::from_value::<ApiResponseEmpty>(empty_failed).is_err());
}
