use super::*;

fn terminal_request(callback: &str) -> Value {
    json!({"kind":"writeStdin", "threadId":"thread-1", "turnId":"turn-1",
        "itemId":"parent-command", "approvalId":callback,
        "command":"write_stdin --session-id 42 yes", "cwd":"/project",
        "availableDecisions":["accept", "cancel"]})
}

#[test]
fn terminal_callbacks_share_a_parent_but_keep_their_own_decisions() {
    let rec = Recorder::new();
    let handler = ApprovalHandler::new(rec.sink());
    let mut responses = Vec::new();
    for (i, callback) in ["stdin-1", "stdin-2"].iter().enumerate() {
        let (respond, calls) = recording_respond();
        handler.handle_request(
            "item/commandExecution/requestApproval",
            &terminal_request(callback),
            RequestId::Number(i as i64),
            respond,
        );
        responses.push(calls);
    }
    let requests = rec.permissions();
    assert_ne!(requests[0].request_id, requests[1].request_id);
    for (i, request) in requests.iter().enumerate() {
        assert_terminal_request(request, &format!("stdin-{}", i + 1));
    }
    resolve(
        &handler,
        decision_for(&requests[1], json!({"behavior":"deny"})),
    );
    resolve(
        &handler,
        decision_for(&requests[0], json!({"behavior":"allow"})),
    );
    assert_eq!(
        responses[0].lock().unwrap()[0],
        (RequestId::Number(0), json!({"decision":"accept"}))
    );
    assert_eq!(
        responses[1].lock().unwrap()[0],
        (RequestId::Number(1), json!({"decision":"cancel"}))
    );
}

fn assert_terminal_request(request: &ControlRequest, callback: &str) {
    assert_eq!(request.tool_name, "write_stdin");
    assert_eq!(request.tool_use_id, callback);
    assert_eq!(request.input["itemId"], "parent-command");
    assert_eq!(request.input["approvalId"], callback);
    assert_eq!(request.input["command"], "write_stdin --session-id 42 yes");
    let choices: Vec<_> = request
        .options
        .as_ref()
        .unwrap()
        .iter()
        .map(|option| option.option_id.as_str())
        .collect();
    assert_eq!(choices, ["accept", "cancel"]);
}

#[test]
fn terminal_input_rejects_unavailable_decisions() {
    for (name, available, scope) in [
        (
            "session grant",
            json!(["accept", "cancel"]),
            json!("session"),
        ),
        ("removed accept", json!(["cancel"]), Value::Null),
    ] {
        let rec = Recorder::new();
        let handler = ApprovalHandler::new(rec.sink());
        let (respond, calls) = recording_respond();
        let mut params = terminal_request("stdin-1");
        params["availableDecisions"] = available.clone();
        handler.handle_request(
            "item/commandExecution/requestApproval",
            &params,
            RequestId::Number(1),
            respond,
        );
        let request = &rec.permissions()[0];
        let options: Vec<_> = request
            .options
            .as_ref()
            .unwrap()
            .iter()
            .map(|option| option.option_id.clone())
            .collect();
        assert_eq!(json!(options), available, "{name}");
        let response: ControlResponse = serde_json::from_value(decision_for(
            request,
            json!({"behavior":"allow", "scope":scope}),
        ))
        .unwrap();
        assert!(handler.resolve(&response).is_err(), "{name}");
        assert!(calls.lock().unwrap().is_empty(), "{name}");
        resolve(&handler, decision_for(request, json!({"behavior":"deny"})));
        assert_eq!(
            calls.lock().unwrap()[0].1,
            json!({"decision":"cancel"}),
            "{name}"
        );
    }
}
