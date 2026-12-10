use super::*;

#[test]
fn auto_mode_unchecked_result_surfaces_reason() {
    let session = session();
    let sink = RecordingSink::default();
    feed(
        &session,
        &sink,
        serde_json::json!({"type":"result","subtype":"success","is_error":true,"errors":["Auto mode could not check some actions Claude tried, so they did not run: Bash. To run them, try again or use another permission mode. [auto_mode_unchecked]"],"permission_denials":[{"tool_name":"Bash","tool_use_id":"t1","tool_input":{},"auto_mode_unchecked":"classifier_unavailable"}]}),
    );
    let result = sink.r().last_result.clone().unwrap();
    assert_eq!(result.is_error, Some(true));
    assert_eq!(result.subtype.as_deref(), Some("success"));
    assert_eq!(
        result.result.as_deref(),
        Some(
            "Auto mode could not check some actions Claude tried, so they did not run: Bash. To run them, try again or use another permission mode. [auto_mode_unchecked]"
        )
    );
}

#[test]
fn multiple_result_errors_lead_with_the_last_and_list_all() {
    let session = session();
    let sink = RecordingSink::default();
    feed(
        &session,
        &sink,
        serde_json::json!({"type":"result","subtype":"success","is_error":true,"errors":["first","last"]}),
    );
    let result = sink.r().last_result.clone().unwrap();
    assert_eq!(result.result.as_deref(), Some("last\n\n- first\n- last"));
}

#[test]
fn error_result_without_errors_keeps_no_detail() {
    let session = session();
    let sink = RecordingSink::default();
    for errors in [serde_json::json!(null), serde_json::json!([])] {
        feed(
            &session,
            &sink,
            serde_json::json!({"type":"result","subtype":"success","is_error":true,"errors":errors}),
        );
        let result = sink.r().last_result.clone().unwrap();
        assert_eq!(result.is_error, Some(true));
        assert_eq!(result.result, None);
    }
}
