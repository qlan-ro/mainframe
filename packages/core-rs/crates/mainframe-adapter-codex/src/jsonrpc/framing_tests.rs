use super::*;
use serde_json::json;

#[test]
fn dispatches_a_valid_object_before_trailing_stdout_noise_on_the_same_line() {
    for (line, expected) in [
        (
            r#"{"method":"a"}progress: still running"#,
            Some(json!([{"method":"a"}])),
        ),
        (r#"{"a":1}{"b":2}"#, Some(json!([{"a":1}, {"b":2}]))),
        // A `}` inside a string must not close the object.
        (r#"{"a":"}"}{"b":2}"#, Some(json!([{"a":"}"}, {"b":2}]))),
        (r#"{"a":1"#, None),
        ("not valid json", None),
    ] {
        let messages = parse_jsonrpc_messages(line).ok().map(|m| json!(m));
        assert_eq!(messages, expected, "{line}");
    }
}
