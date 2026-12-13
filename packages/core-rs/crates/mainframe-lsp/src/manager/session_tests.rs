use std::path::Path;

use serde_json::json;

use crate::test_fixtures::{
    INITIALIZE_REQUEST, bounded, echo_manager, message, script_manager, spawn, timeouts, wait_for,
};
use crate::{ClientEvent, LspClient, LspManager, framing, protocol};

const INITIALIZE_RESPONSE: &str = r#"{"jsonrpc":"2.0","id":1,"result":{"capabilities":{}}}"#;
const SECOND_INITIALIZE: &str = r#"{"jsonrpc":"2.0","id":7,"method":"initialize","params":{}}"#;
const INITIALIZED: &str = r#"{"jsonrpc":"2.0","method":"initialized"}"#;

fn did_open(uri: &str) -> String {
    json!({
        "jsonrpc": "2.0",
        "method": "textDocument/didOpen",
        "params": { "textDocument": { "uri": uri, "languageId": "typescript", "version": 1, "text": "" } }
    })
    .to_string()
}

fn configuration(id: u32) -> String {
    json!({"jsonrpc":"2.0","id":id,"method":"workspace/configuration","params":{"items":[{}]}})
        .to_string()
}

/// Servers that print `startup`, then record their stdin in `dir/input`.
/// Tests play the rest of the server's output with `LspServerHandle::play`.
fn recording_manager(dir: &Path, startup: &str) -> LspManager {
    let frame = if startup.is_empty() {
        Vec::new()
    } else {
        framing::encode(startup)
    };
    std::fs::write(dir.join("frame"), frame).unwrap();
    let dir = dir.display();
    script_manager(&format!("cat {dir}/frame; cat > {dir}/input"), timeouts())
}

fn input(dir: &Path) -> String {
    std::fs::read_to_string(dir.join("input")).unwrap_or_default()
}

async fn wait_for_input(dir: &Path, expected: &str) {
    wait_for(expected, || input(dir).contains(expected)).await;
}

async fn recv_json(client: &mut LspClient) -> serde_json::Value {
    let Some(ClientEvent::Message(text)) = bounded(client.recv()).await else {
        panic!("expected a message");
    };
    serde_json::from_str(&text).unwrap()
}

#[tokio::test]
async fn a_session_joining_a_pending_handshake_completes_it_without_a_second_initialize() {
    let dir = tempfile::tempdir().unwrap();
    let manager = recording_manager(dir.path(), "");
    let handle = spawn(&manager).await;
    let mut first = manager.attach(&handle);
    first.forward(INITIALIZE_REQUEST.to_owned()).await;

    let mut second = manager.attach(&handle);
    assert!(second.is_reattach());
    second.forward(SECOND_INITIALIZE.to_owned()).await;
    handle.play(INITIALIZE_RESPONSE);
    assert_eq!(
        recv_json(&mut second).await,
        json!({ "jsonrpc": "2.0", "id": 7, "result": { "capabilities": {} } })
    );
    // The first session left before `initialized`, so the server needs it.
    second.forward(INITIALIZED.to_owned()).await;
    wait_for_input(dir.path(), INITIALIZED).await;
    assert_eq!(
        input(dir.path())
            .matches(r#""method":"initialize""#)
            .count(),
        1
    );
    manager.shutdown_all().await;
}

#[tokio::test]
async fn a_refused_handshake_lets_the_parked_initialize_through() {
    let dir = tempfile::tempdir().unwrap();
    let manager = recording_manager(dir.path(), "");
    let handle = spawn(&manager).await;
    let mut first = manager.attach(&handle);
    first.forward(INITIALIZE_REQUEST.to_owned()).await;
    let mut second = manager.attach(&handle);
    second.forward(SECOND_INITIALIZE.to_owned()).await;

    handle.play(r#"{"jsonrpc":"2.0","id":1,"error":{"code":-32600,"message":"refused"}}"#);
    wait_for_input(dir.path(), SECOND_INITIALIZE).await;
    let accepted = r#"{"jsonrpc":"2.0","id":7,"result":{"capabilities":{}}}"#;
    handle.play(accepted);
    assert_eq!(bounded(second.recv()).await, message(accepted));
    assert_eq!(
        handle.initialize_result(),
        Some(json!({ "capabilities": {} }))
    );
    manager.shutdown_all().await;
}

#[tokio::test]
async fn a_replaying_session_answers_server_requests_without_leaving_the_replay() {
    let dir = tempfile::tempdir().unwrap();
    let manager = recording_manager(dir.path(), "");
    let handle = spawn(&manager).await;
    let mut first = manager.attach(&handle);
    first.forward(INITIALIZE_REQUEST.to_owned()).await;
    let mut second = manager.attach(&handle);

    let request = r#"{"jsonrpc":"2.0","id":"s1","method":"window/showMessageRequest"}"#;
    handle.play(request);
    assert_eq!(bounded(second.recv()).await, message(request));

    // Answering it does not end the replay: the editor's own `initialize`
    // still waits for the first one's result rather than reaching the server.
    let answer = r#"{"jsonrpc":"2.0","id":"s1","result":null}"#;
    second.forward(answer.to_owned()).await;
    second.forward(SECOND_INITIALIZE.to_owned()).await;
    handle.play(INITIALIZE_RESPONSE);
    assert_eq!(
        recv_json(&mut second).await,
        json!({ "jsonrpc": "2.0", "id": 7, "result": { "capabilities": {} } })
    );
    wait_for_input(dir.path(), answer).await;
    assert_eq!(
        input(dir.path())
            .matches(r#""method":"initialize""#)
            .count(),
        1
    );
    manager.shutdown_all().await;
}

#[tokio::test]
async fn a_departing_session_leaves_no_request_unanswered() {
    let dir = tempfile::tempdir().unwrap();
    let manager = recording_manager(dir.path(), "");
    let handle = spawn(&manager).await;
    let mut client = manager.attach(&handle);
    handle.play(&configuration(3));
    handle.play(&configuration(4));
    assert_eq!(bounded(client.recv()).await, message(&configuration(3)));
    assert_eq!(bounded(client.recv()).await, message(&configuration(4)));

    let answer = r#"{"jsonrpc":"2.0","id":3,"result":[{"answered":true}]}"#;
    client.forward(answer.to_owned()).await;
    drop(client);
    wait_for_input(dir.path(), r#"{"id":4,"jsonrpc":"2.0","result":[null]}"#).await;
    let input = input(dir.path());
    assert!(input.contains(answer), "{input}");
    assert!(
        !input.contains(r#"{"id":3,"jsonrpc":"2.0","result":[null]}"#),
        "{input}"
    );
    manager.shutdown_all().await;
}

#[tokio::test]
async fn a_server_request_without_an_editor_is_answered() {
    let dir = tempfile::tempdir().unwrap();
    let manager = recording_manager(dir.path(), &configuration(3));
    spawn(&manager).await;
    wait_for_input(dir.path(), r#"{"id":3,"jsonrpc":"2.0","result":[null]}"#).await;
    manager.shutdown_all().await;
}

#[tokio::test]
async fn a_detached_session_has_its_documents_closed() {
    let dir = tempfile::tempdir().unwrap();
    let manager = recording_manager(dir.path(), "");
    let handle = spawn(&manager).await;
    let mut client = manager.attach(&handle);
    client.forward(did_open("file:///a.ts")).await;
    drop(client);
    wait_for_input(dir.path(), &protocol::did_close("file:///a.ts")).await;
    manager.shutdown_all().await;
}

/// Forwards `text` to a `cat` server and consumes its echo.
async fn round_trip(client: &mut LspClient, text: &str) {
    client.forward(text.to_owned()).await;
    assert_eq!(bounded(client.recv()).await, message(text));
}

#[tokio::test]
async fn a_replaced_session_leaves_only_its_open_documents_closed() {
    let manager = echo_manager();
    let handle = spawn(&manager).await;
    let mut first = manager.attach(&handle);
    round_trip(&mut first, &did_open("file:///a.ts")).await;
    round_trip(&mut first, &did_open("file:///b.ts")).await;
    round_trip(&mut first, &protocol::did_close("file:///b.ts")).await;

    let mut second = manager.attach(&handle);
    assert_eq!(
        bounded(second.recv()).await,
        message(&protocol::did_close("file:///a.ts"))
    );
    round_trip(&mut second, r#"{"jsonrpc":"2.0","method":"ping"}"#).await;
    manager.shutdown_all().await;
}
