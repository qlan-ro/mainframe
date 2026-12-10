use super::*;
use serde_json::json;

#[test]
fn attempt_fraction_reads_the_first_real_fraction() {
    for (text, expected) in [
        ("Reconnecting... 2/5", Some((2, 5))),
        ("Reconnecting... 10/12 (x)", Some((10, 12))),
        ("retry 1/5 then 3/9", Some((1, 5))),
        ("see https://x.test/a then 4/6", Some((4, 6))),
        ("a/b 7/ 8", None),
        ("since 2026/12/04 at /v2/3: retrying 2/5", Some((2, 5))),
        ("api/v1/2", None),
        ("(3/4).", Some((3, 4))),
        ("Reconnecting... waiting for network", None),
        ("", None),
        ("99999999999999999999/5", None),
    ] {
        assert_eq!(attempt_fraction(text), expected, "{text}");
    }
}

#[test]
fn absent_optionals_are_skipped_on_the_wire() {
    let params = RetryStatusParams {
        session_id: "s".into(),
        attempt: 2,
        max_attempts: None,
        reason: None,
    };
    assert_eq!(
        serde_json::to_value(&params).unwrap(),
        json!({"sessionId": "s", "attempt": 2})
    );
}
