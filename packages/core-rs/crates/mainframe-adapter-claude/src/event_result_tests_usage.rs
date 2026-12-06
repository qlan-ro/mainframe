use super::*;

#[test]
fn result_input_totals_saturate() {
    let event =
        serde_json::json!({"usage": {"input_tokens": i64::MAX, "cache_read_input_tokens": 1}});
    let (_, usage, input, _) = result_usage(None, &event);
    assert_eq!(input, i64::MAX);
    let (context, _, input, _) = result_usage(usage, &Value::Null);
    assert_eq!(context, Some(i64::MAX));
    assert_eq!(input, i64::MAX);
}
