use super::*;
use serde_json::json;

/// The shapes `tests/turn_error.rs` does not send through a whole turn.
#[test]
fn every_error_shape_earns_its_headline_or_none() {
    let short = "stream closed before response.completed";
    let streamed = |raw: &str| format!("{STREAM_HEADLINE}\n\n{raw}");
    let cases = [
        (
            json!({"responseStreamDisconnected": {"httpStatusCode": null}}),
            "gone",
            streamed("gone"),
        ),
        (
            json!({"responseTooManyFailedAttempts": {"httpStatusCode": 503}}),
            "gone",
            streamed("gone"),
        ),
        (
            json!({"responseTooManyFailedAttempts": {}}),
            "gone",
            streamed("gone"),
        ),
        (
            json!({"responseTooManyFailedAttempts": 7}),
            "gone",
            streamed("gone"),
        ),
        (json!("serverOverloaded"), short, streamed(short)),
        (Value::Null, short, streamed(short)),
        (json!("other"), "  ", GENERIC_HEADLINE.into()),
        (json!("contextWindowExceeded"), "gone", "gone".into()),
        (json!([]), "gone", "gone".into()),
    ];
    for (info, raw, expected) in cases {
        let described = describe(raw.into(), classify(Some(&info)));
        assert_eq!(described, expected, "{info} {raw}");
    }
}
