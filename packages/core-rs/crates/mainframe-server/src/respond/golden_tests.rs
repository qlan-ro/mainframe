use super::*;
use axum::body::to_bytes;

#[tokio::test]
async fn envelopes_are_byte_identical_and_only_fail_or_internal_hides_the_cause() {
    let private = mainframe_db::DbError::Invariant("private detail".into());
    let mut cases = vec![
        (
            ok(json!({ "a": 1 })),
            200,
            r#"{"data":{"a":1},"success":true}"#,
        ),
        (ok_empty(), 200, r#"{"success":true}"#),
        (
            fail_with(&private),
            500,
            r#"{"error":"private detail","success":false}"#,
        ),
        (
            fail_or_internal("test", &private),
            500,
            r#"{"error":"Internal server error","success":false}"#,
        ),
    ];
    for status in [400, 401, 403, 404, 409, 413, 422, 429, 500, 503] {
        let response = fail(
            StatusCode::from_u16(status).unwrap(),
            "message \"quoted\"\nnext",
        );
        let expected = r#"{"error":"message \"quoted\"\nnext","success":false}"#;
        cases.push((response, status, expected));
    }
    for (response, status, expected) in cases {
        assert_eq!(response.status().as_u16(), status, "{expected}");
        assert_eq!(response.headers()["content-type"], "application/json");
        let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        assert_eq!(std::str::from_utf8(&bytes).unwrap(), expected, "{status}");
    }
}
