use super::*;

#[test]
fn editor_messages_are_classified_by_method_and_id() {
    let uri = || "file:///a.ts".to_owned();
    let rows = [
        (
            "initialize request",
            r#"{"jsonrpc":"2.0","id":3,"method":"initialize","params":{}}"#,
            EditorMessage::Initialize { id: json!(3) },
        ),
        (
            "initialize without an id",
            r#"{"jsonrpc":"2.0","id":null,"method":"initialize"}"#,
            EditorMessage::Other,
        ),
        (
            "initialized",
            r#"{"jsonrpc":"2.0","method":"initialized","params":{}}"#,
            EditorMessage::Initialized,
        ),
        (
            "didOpen",
            r#"{"jsonrpc":"2.0","method":"textDocument/didOpen","params":{"textDocument":{"uri":"file:///a.ts","languageId":"typescript","version":1,"text":"x"}}}"#,
            EditorMessage::DidOpen { uri: uri() },
        ),
        (
            "didClose",
            r#"{"jsonrpc":"2.0","method":"textDocument/didClose","params":{"textDocument":{"uri":"file:///a.ts"}}}"#,
            EditorMessage::DidClose { uri: uri() },
        ),
        (
            "didOpen without a document",
            r#"{"jsonrpc":"2.0","method":"textDocument/didOpen","params":{}}"#,
            EditorMessage::Other,
        ),
        (
            "a request",
            r#"{"jsonrpc":"2.0","id":4,"method":"textDocument/hover"}"#,
            EditorMessage::Other,
        ),
        (
            "a reply to a server request",
            r#"{"jsonrpc":"2.0","id":"s1","result":null}"#,
            EditorMessage::Response { id: json!("s1") },
        ),
        ("not JSON", "not json", EditorMessage::Other),
    ];
    for (name, message, expected) in rows {
        assert_eq!(classify_editor(message), expected, "{name}");
    }
}

#[test]
fn server_messages_are_classified_by_method_and_id() {
    let rows = [
        (
            "request",
            r#"{"jsonrpc":"2.0","id":2,"method":"window/workDoneProgress/create","params":{}}"#,
            ServerMessage::Request { id: json!(2) },
        ),
        (
            "response",
            r#"{"jsonrpc":"2.0","id":"x","result":{"capabilities":{}}}"#,
            ServerMessage::Response { id: json!("x") },
        ),
        (
            "notification",
            r#"{"jsonrpc":"2.0","method":"window/logMessage","params":{}}"#,
            ServerMessage::Other,
        ),
        ("not JSON", "garbage", ServerMessage::Other),
    ];
    for (name, message, expected) in rows {
        assert_eq!(classify_server(message), expected, "{name}");
    }
}

#[test]
fn server_requests_get_a_reply_that_lets_the_server_carry_on() {
    let rows = [
        (
            "configuration answers one null per item",
            json!({"jsonrpc":"2.0","id":1,"method":"workspace/configuration","params":{"items":[{},{}]}}),
            Some(json!({"jsonrpc":"2.0","id":1,"result":[null,null]})),
        ),
        (
            "progress tokens are accepted",
            json!({"jsonrpc":"2.0","id":"p","method":"window/workDoneProgress/create","params":{"token":"t"}}),
            Some(json!({"jsonrpc":"2.0","id":"p","result":null})),
        ),
        (
            "registrations are accepted",
            json!({"jsonrpc":"2.0","id":2,"method":"client/registerCapability","params":{}}),
            Some(json!({"jsonrpc":"2.0","id":2,"result":null})),
        ),
        (
            "refresh requests are accepted",
            json!({"jsonrpc":"2.0","id":3,"method":"workspace/semanticTokens/refresh"}),
            Some(json!({"jsonrpc":"2.0","id":3,"result":null})),
        ),
        (
            "anything else fails",
            json!({"jsonrpc":"2.0","id":4,"method":"workspace/applyEdit","params":{}}),
            Some(
                json!({"jsonrpc":"2.0","id":4,"error":{"code":-32803,"message":"No editor is attached"}}),
            ),
        ),
        (
            "notifications need no reply",
            json!({"jsonrpc":"2.0","method":"textDocument/publishDiagnostics","params":{}}),
            None,
        ),
        (
            "responses need no reply",
            json!({"jsonrpc":"2.0","id":5,"result":null}),
            None,
        ),
    ];
    for (name, message, expected) in rows {
        let reply =
            fallback_reply(&message).map(|reply| serde_json::from_str::<Value>(&reply).unwrap());
        assert_eq!(reply, expected, "{name}");
    }
}
