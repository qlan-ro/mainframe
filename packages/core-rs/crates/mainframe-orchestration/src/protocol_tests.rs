use super::*;

#[test]
fn version_negotiation_echoes_supported_and_falls_back_to_newest() {
    assert_eq!(negotiate_version(Some("2025-11-25")), "2025-11-25");
    assert_eq!(negotiate_version(Some("2025-06-18")), "2025-06-18");
    assert_eq!(negotiate_version(Some("2024-11-05")), "2025-11-25");
    assert_eq!(negotiate_version(None), "2025-11-25");
}

#[test]
fn header_check_accepts_only_listed_versions_and_initialize_downgrades_newer_ones() {
    assert!(is_supported_version("2025-11-25"));
    assert!(!is_supported_version("1999-01-01"));
    assert!(!is_supported_version("2026-07-28"));
    let result = initialize_result(
        &json!({ "protocolVersion": "2026-07-28" }),
        "1.2.3",
        INSTRUCTIONS,
    );
    assert_eq!(result["protocolVersion"], "2025-11-25");
}

#[test]
fn initialize_reports_tools_capability_and_short_instructions() {
    let result = initialize_result(
        &json!({ "protocolVersion": "2025-03-26" }),
        "1.2.3",
        INSTRUCTIONS,
    );
    assert_eq!(result["protocolVersion"], "2025-03-26");
    assert_eq!(result["capabilities"]["tools"]["listChanged"], false);
    assert_eq!(result["serverInfo"]["name"], "mainframe");
    assert_eq!(result["serverInfo"]["version"], "1.2.3");
    assert!(INSTRUCTIONS.chars().count() <= 800);
}

#[test]
fn initialize_tells_a_shared_bot_only_about_its_own_tools() {
    let told =
        |bot| initialize_result(&json!({}), "1.2.3", instructions(bot))["instructions"].clone();
    assert_eq!(told(None), INSTRUCTIONS);
    assert_eq!(told(Some(BotKind::Private)), INSTRUCTIONS);
    assert_eq!(told(Some(BotKind::Shared)), SHARED_BOT_PROMPT);
}

#[test]
fn classify_sorts_requests_notifications_and_responses() {
    let req = classify(br#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#);
    assert!(matches!(req, Ok(Incoming::Request { .. })));
    let note = classify(br#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#);
    assert!(matches!(note, Ok(Incoming::Notification { .. })));
    let resp = classify(br#"{"jsonrpc":"2.0","id":"a","result":{}}"#);
    assert_eq!(resp, Ok(Incoming::Response));
}

#[test]
fn classify_rejects_parse_errors_batches_and_bad_envelopes() {
    for (body, code, id) in [
        ("{not json", -32700, Value::Null),
        ("[]", -32600, Value::Null),
        (r#"{"id":1,"method":"ping"}"#, -32600, json!(1)),
        (r#"{"jsonrpc":"2.0","id":"a"}"#, -32600, json!("a")),
        (
            r#"{"jsonrpc":"2.0","id":{},"method":"ping"}"#,
            -32600,
            Value::Null,
        ),
        (
            r#"{"jsonrpc":"2.0","id":1.5,"method":"ping"}"#,
            -32600,
            Value::Null,
        ),
        (r#"{"id":true,"method":"ping"}"#, -32600, Value::Null),
    ] {
        let Err(RpcReply::BadRequest(reply)) = classify(body.as_bytes()) else {
            panic!("expected bad request for {body}");
        };
        assert_eq!(reply["error"]["code"], code, "{body}");
        assert_eq!(reply.get("id"), Some(&id), "{body}");
    }
}
