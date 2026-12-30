//! Resolving a command/file-change approval, whose answer is a decision
//! string rather than an answer map.

use super::*;

#[test]
fn accept_for_session_reaches_codex() {
    let rec = Recorder::new();
    let handler = ApprovalHandler::new(rec.sink());
    let (respond, calls) = recording_respond();
    handler.handle_request(
        "item/commandExecution/requestApproval",
        &json!({ "itemId": "tc9", "command": "cargo test" }),
        RequestId::Number(22),
        respond,
    );
    let request = rec.permissions()[0].clone();

    resolve(
        &handler,
        json!({
            "requestId": request.request_id,
            "toolUseId": request.tool_use_id,
            "behavior": "allow",
            "scope": "session",
        }),
    );

    assert_eq!(
        calls.lock().unwrap()[0].1,
        json!({ "decision": "acceptForSession" })
    );
}

/// The protocol takes one decision for the edit and the folder together.
#[test]
fn an_edit_that_asks_for_a_whole_folder_says_so_and_is_answered_as_chosen() {
    for (answer, decision) in [
        (json!({ "behavior": "allow" }), "accept"),
        (
            json!({ "behavior": "allow", "scope": "session" }),
            "acceptForSession",
        ),
        (json!({ "behavior": "deny" }), "decline"),
    ] {
        let rec = Recorder::new();
        let handler = ApprovalHandler::new(rec.sink());
        let (respond, calls) = recording_respond();
        handler.handle_request(
            "item/fileChange/requestApproval",
            &json!({ "itemId": "edit", "grantRoot": "/work/shared" }),
            RequestId::Number(22),
            respond,
        );
        let request = rec.permissions()[0].clone();
        assert_eq!(request.input["grantRoot"], "/work/shared");

        resolve(&handler, decision_for(&request, answer));

        assert_eq!(calls.lock().unwrap()[0].1, json!({ "decision": decision }));
    }
}

/// A reply the app-server's stdin cannot take (its queue is full).
fn failing_respond() -> RespondFn {
    Box::new(|_, _| {
        Err(JsonRpcError(
            "Response to request 22 not written: child stdin queue full".to_string(),
        ))
    })
}

#[test]
fn an_unwritten_approval_reply_is_an_error_for_the_caller() {
    let rec = Recorder::new();
    let handler = ApprovalHandler::new(rec.sink());
    handler.handle_request(
        "item/commandExecution/requestApproval",
        &json!({ "itemId": "tc9", "command": "cargo test" }),
        RequestId::Number(22),
        failing_respond(),
    );
    let request = rec.permissions()[0].clone();
    let response: ControlResponse =
        serde_json::from_value(decision_for(&request, json!({ "behavior": "allow" }))).unwrap();

    let error = handler.resolve(&response).unwrap_err();

    assert_eq!(
        error.0,
        "Response to request 22 not written: child stdin queue full"
    );
}

#[test]
fn a_retry_after_an_unwritten_reply_answers_codex() {
    let rec = Recorder::new();
    let handler = ApprovalHandler::new(rec.sink());
    let attempts: Calls = Arc::new(Mutex::new(Vec::new()));
    let seen = attempts.clone();
    let respond: RespondFn = Box::new(move |id, value| {
        let mut seen = seen.lock().unwrap();
        seen.push((id, value));
        if seen.len() == 1 {
            return Err(JsonRpcError("child stdin queue full".to_string()));
        }
        Ok(())
    });
    handler.handle_request(
        "item/commandExecution/requestApproval",
        &json!({ "itemId": "tc9", "command": "cargo test" }),
        RequestId::Number(22),
        respond,
    );
    let request = rec.permissions()[0].clone();
    let response: ControlResponse =
        serde_json::from_value(decision_for(&request, json!({ "behavior": "allow" }))).unwrap();

    assert!(handler.resolve(&response).is_err());
    handler.resolve(&response).unwrap();

    let attempts = attempts.lock().unwrap();
    assert_eq!(attempts.len(), 2);
    assert_eq!(
        attempts[1],
        (RequestId::Number(22), json!({ "decision": "accept" }))
    );
}

#[test]
fn an_unwritten_automatic_reply_is_reported_on_the_session() {
    let rec = Recorder::new();
    let handler = ApprovalHandler::new(rec.sink());

    handler.handle_request(
        "item/unknown/request",
        &json!({}),
        RequestId::Number(22),
        failing_respond(),
    );

    assert_eq!(
        rec.errors(),
        vec!["Response to request 22 not written: child stdin queue full".to_string()]
    );
}

fn mcp_approval(persist: Value) -> Value {
    json!({
        "threadId": "t1", "turnId": "u1", "serverName": "linear", "mode": "form",
        "message": "Allow the linear MCP server to run tool \"create_issue\"?",
        "requestedSchema": { "type": "object", "properties": {} },
        "_meta": {
            "codex_approval_kind": "mcp_tool_call",
            "tool_name": "create_issue",
            "tool_params": { "title": "Bug" },
            "persist": persist,
        },
    })
}

#[test]
fn a_tool_of_the_users_mcp_server_asks_before_it_runs() {
    for (decision, reply) in [
        (
            json!({ "behavior": "allow" }),
            json!({ "action": "accept" }),
        ),
        (
            json!({ "behavior": "allow", "scope": "session" }),
            json!({ "action": "accept", "_meta": { "persist": "session" } }),
        ),
        (
            json!({ "behavior": "deny" }),
            json!({ "action": "decline" }),
        ),
    ] {
        let rec = Recorder::new();
        let handler = ApprovalHandler::new(rec.sink());
        let (respond, calls) = recording_respond();
        handler.handle_request(
            "mcpServer/elicitation/request",
            &mcp_approval(json!(["session", "always"])),
            RequestId::Number(60),
            respond,
        );
        let request = rec.permissions()[0].clone();
        assert_eq!(request.tool_name, "mcp__linear__create_issue");
        assert_eq!(request.input["arguments"], json!({ "title": "Bug" }));
        assert!(calls.lock().unwrap().is_empty());

        resolve(&handler, decision_for(&request, decision));

        assert_eq!(*calls.lock().unwrap(), vec![(RequestId::Number(60), reply)]);
    }
}

#[test]
fn an_mcp_tool_is_accepted_for_the_session_only_when_codex_offers_it() {
    for (persist, expected) in [
        (
            json!("session"),
            vec!["accept", "acceptForSession", "decline"],
        ),
        (json!("always"), vec!["accept", "decline"]),
        (Value::Null, vec!["accept", "decline"]),
    ] {
        let rec = Recorder::new();
        let handler = ApprovalHandler::new(rec.sink());
        let (respond, _) = recording_respond();
        handler.handle_request(
            "mcpServer/elicitation/request",
            &mcp_approval(persist.clone()),
            RequestId::Number(61),
            respond,
        );
        let options = rec.permissions()[0].options.clone().unwrap();
        let offered: Vec<_> = options.iter().map(|o| o.option_id.as_str()).collect();
        assert_eq!(offered, expected, "{persist}");
    }
}
