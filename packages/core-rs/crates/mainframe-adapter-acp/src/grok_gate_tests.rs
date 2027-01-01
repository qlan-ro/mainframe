//! What Grok asks the person, and how each answer reaches it.
use super::*;
use mainframe_types::adapter::ControlBehavior;

fn refuse(gate: &Value, reason: Option<&str>) -> ControlResponse {
    ControlResponse {
        behavior: ControlBehavior::Deny,
        message: reason.map(String::from),
        ..allow(gate)
    }
}

#[tokio::test]
async fn each_mode_asks_only_for_what_it_should() {
    let grok = Grok::new(json!({}));
    let (s, mut rx) = grok.start(json!({})).await;
    for (i, (mode, asks)) in [
        (ExecutionMode::Default, vec!["in", "out", "cmd"]),
        (ExecutionMode::AcceptEdits, vec!["out", "cmd"]),
        (ExecutionMode::Yolo, vec![]),
        (ExecutionMode::Auto, vec!["in", "out", "cmd"]),
    ]
    .into_iter()
    .enumerate()
    {
        s.set_permission_mode(mode).await.unwrap();
        let seen = turn(s.as_ref(), &mut rx, "edits", allow).await;
        let asks: Vec<_> = asks.into_iter().map(|id| nth(id, i)).collect();
        assert_eq!(gates(&seen), asks, "{mode:?}");
        assert_eq!(result(&seen, &nth("cmd", i))["content"], "ok\n", "{mode:?}");
    }
    assert!(grok.asked("session/set_mode").is_empty());
    s.kill().await.unwrap();
}

#[tokio::test]
async fn a_plan_waits_for_its_answer_in_every_mode() {
    let wait = "Wait for their next message";
    for (behavior, message, told, asks) in [
        ("allow", None, None, vec!["plan-1", "out", "cmd"]),
        ("deny", Some("Use tabs"), Some("Use tabs"), vec!["plan-1"]),
        ("deny", None, Some(wait), vec!["plan-1"]),
    ] {
        let grok = Grok::new(json!({}));
        let (s, mut rx) = grok
            .start(json!({"planMode":true,"permissionMode":"yolo"}))
            .await;
        assert_eq!(grok.asked("session/set_mode")[0]["modeId"], "plan");
        let seen = turn(s.as_ref(), &mut rx, "plan", |gate| {
            let mut reply = match behavior {
                "allow" => allow(gate),
                _ => refuse(gate, message),
            };
            reply.execution_mode = Some(ExecutionMode::AcceptEdits);
            reply
        })
        .await;
        let plan = "# Plan\n\n1. Ship it";
        assert_eq!(call(&seen, "plan-1")["name"], "ExitPlanMode");
        assert_eq!(call(&seen, "plan-1")["input"]["plan"], plan);
        let gate = seen.iter().find(|e| e["requestId"].is_string()).unwrap();
        assert_eq!(gate["toolName"], "ExitPlanMode");
        assert_eq!(gate["input"]["plan"], plan);
        assert_eq!(gates(&seen), asks, "{behavior}");
        if let Some(told) = told {
            let said = |e: &Value| e["text"].as_str().is_some_and(|t| t.contains(told));
            assert!(seen.iter().any(said), "{told}");
        }
        s.set_permission_mode(ExecutionMode::Default).await.unwrap();
        // Grok left plan mode by itself, so only a refused plan keeps it there.
        assert_eq!(grok.asked("session/set_mode").len(), 1);
        s.kill().await.unwrap();
    }
}

#[tokio::test]
async fn a_plan_grok_starts_itself_stops_unattended_until_it_is_approved() {
    let grok = Grok::new(json!({}));
    let (s, mut rx) = grok.start(json!({"permissionMode":"yolo"})).await;
    let seen = turn(s.as_ref(), &mut rx, "own plan", |gate| {
        let mut reply = allow(gate);
        reply.execution_mode = Some(ExecutionMode::Yolo);
        reply
    })
    .await;
    assert_eq!(call(&seen, "enter")["name"], "EnterPlanMode");
    assert_eq!(gates(&seen), ["look", "plan-1"]);
    assert_eq!(seen.last().unwrap(), "success");
    s.kill().await.unwrap();
}

#[tokio::test]
async fn a_plan_grok_takes_back_while_its_chat_reopens_is_not_asked() {
    let grok = Grok::new(json!({"takenBack":true}));
    let s = grok.session(true);
    let mut rx = spawn(s.as_ref(), json!({})).await.unwrap();
    let seen = turn(s.as_ref(), &mut rx, "edits", allow).await;
    assert_eq!(gates(&seen), ["in", "out", "cmd"]);
    s.kill().await.unwrap();
}

/// The answers the chat's question card lists.
fn shown_answers(adapter: &AcpAdapter, seen: &[Value]) -> Value {
    let message = |kind: &str, block: &Value| {
        let message =
            json!({"id":kind,"chatId":"chat","type":kind,"content":[block],"timestamp":""});
        serde_json::from_value(message).unwrap()
    };
    let asked = seen.iter().find(|e| e["type"] == "tool_use").unwrap();
    let display = mainframe_display::display_pipeline::prepare_messages_with_decoders(
        &[
            message("tool_use", asked),
            message("tool_result", result(seen, "ask")),
        ],
        None,
        adapter.display_decoders().as_ref(),
    );
    let shown = &json!(display)[0]["content"][0]["result"]["askUserQuestion"];
    let answers = shown.as_array().unwrap().iter();
    answers.map(|a| a["answer"].clone()).collect()
}

#[tokio::test]
async fn answers_reach_grok_by_question_and_typed_ones_as_notes() {
    let grok = Grok::new(json!({}));
    let (s, mut rx) = grok.start(json!({"permissionMode":"yolo"})).await;
    let given = json!({"answers":{"q0":"Large","q1":["Small","Huge"],"q2":"Tiny"}});
    let seen = turn(s.as_ref(), &mut rx, "questions", |gate| {
        assert_eq!(gate["toolName"], "AskUserQuestion");
        assert_eq!(gate["input"]["questions"][1]["multiSelect"], true);
        answer(gate, given.clone())
    })
    .await;
    let told = |seen: &[Value]| -> Value {
        let text = seen.iter().find_map(|e| e["text"].as_str()).unwrap();
        serde_json::from_str(text).unwrap()
    };
    assert_eq!(
        told(&seen),
        json!({"outcome":"accepted",
            "answers":{"Size?":"Large","Which?":["Small","Other"],"Else?":["Other"]},
            "annotations":{"Which?":{"notes":"Huge"},"Else?":{"notes":"Tiny"}}})
    );
    let kept: Value =
        serde_json::from_str(result(&seen, "ask")["content"].as_str().unwrap()).unwrap();
    assert_eq!(
        kept,
        json!({"answers":{"Size?":"Large","Which?":["Small","Huge"],"Else?":"Tiny"}})
    );
    assert_eq!(
        shown_answers(&grok.adapter, &seen),
        json!([["Large"], ["Small", "Huge"], ["Tiny"]])
    );
    let seen = turn(s.as_ref(), &mut rx, "questions", |gate| refuse(gate, None)).await;
    assert_eq!(told(&seen), json!({"outcome":"cancelled"}));
    assert_eq!(
        result(&seen, "ask-1")["content"],
        "User skipped the question"
    );
    s.kill().await.unwrap();
}

#[test]
fn a_reopened_question_named_only_by_id_shows_what_was_picked() {
    let mut call = crate::tool::Call::of(&json!({
        "status":"completed","_meta":{"x.ai/tool":{"name":"ask_user_question"}},
        "rawInput":{"questions":[{"question":"Size?","options":[{"label":"Small"}]}]},
        "content":[{"type":"content","content":{"type":"text",
            "text":"User questions responses:\nQuestion size: Selected option(s) s"}}],
        "rawOutput":{"UserAnswered":{"answers":[{"question":"Size?","picked":["Small"]}]}}}));
    call.tool_use("ask");
    let content = json!(call.result("ask", false))["content"].clone();
    assert_eq!(content, r#"{"answers":{"Size?":["Small"]}}"#);
}

#[tokio::test]
async fn a_refusal_ends_the_turn_unless_it_says_why() {
    let grok = Grok::new(json!({}));
    let (s, mut rx) = grok.start(json!({})).await;
    for (i, (reason, said, end)) in [
        (None, "Refused", "interrupted"),
        (Some("Use make"), "Use make", "success"),
    ]
    .into_iter()
    .enumerate()
    {
        let seen = turn(s.as_ref(), &mut rx, "deny", |gate| refuse(gate, reason)).await;
        assert_eq!(result(&seen, &nth("cmd", i))["content"], said);
        assert_eq!(result(&seen, &nth("cmd", i))["denied"], true);
        assert_eq!(seen.last().unwrap(), end);
    }
    s.kill().await.unwrap();
}

#[tokio::test]
async fn a_plan_grok_takes_back_between_turns_leaves_the_chat_at_rest() {
    let grok = Grok::new(json!({"reissue":true,"takenBackLate":true}));
    let s = grok.session(true);
    let mut rx = spawn(s.as_ref(), json!({})).await.unwrap();
    assert_eq!(event(&mut rx).await["name"], "ExitPlanMode");
    let gate = event(&mut rx).await;
    s.set_model("plain".into()).await.unwrap();
    assert_eq!(event(&mut rx).await["cancel"], gate["requestId"]);
    assert_eq!(event(&mut rx).await, "interrupted");
    let late = s.respond_to_permission(allow(&gate)).await.unwrap_err();
    assert!(late.to_string().contains("no longer pending"), "{late}");
    s.kill().await.unwrap();
}

#[tokio::test]
async fn stop_settles_a_plan_asked_between_turns() {
    let grok = Grok::new(json!({"reissue":true}));
    let s = grok.session(true);
    let mut rx = spawn(s.as_ref(), json!({})).await.unwrap();
    assert_eq!(event(&mut rx).await["name"], "ExitPlanMode");
    let gate = event(&mut rx).await;
    s.interrupt().await.unwrap();
    assert_eq!(event(&mut rx).await["cancel"], gate["requestId"]);
    assert_eq!(event(&mut rx).await, "interrupted");
    assert_eq!(event(&mut rx).await["partial"], "Stopped");
    s.kill().await.unwrap();
}

#[tokio::test]
async fn an_approval_that_does_not_reach_grok_leaves_the_plan_waiting() {
    let grok = Grok::new(json!({}));
    let (s, mut rx) = grok.start(json!({"planMode":true})).await;
    say(s.as_ref(), "deaf").await;
    assert_eq!(event(&mut rx).await["name"], "ExitPlanMode");
    let gate = event(&mut rx).await;
    // The write that finds the pipe closed is accepted; those after it are not.
    let lost = tokio::time::timeout(Duration::from_millis(500), s.set_model("plain".into()));
    assert!(lost.await.is_err());
    for _ in 0..2 {
        let mut approval = allow(&gate);
        approval.execution_mode = Some(ExecutionMode::Yolo);
        let error = s.respond_to_permission(approval).await.unwrap_err();
        assert!(error.to_string().contains("Cannot write"), "{error}");
    }
    std::fs::write(grok.root.path().join("go"), "").unwrap();
    assert_eq!(event(&mut rx).await["name"], "Write");
    assert_eq!(event(&mut rx).await["toolUseId"], "in");
    s.kill().await.unwrap();
}

/// It would make Grok stop asking while the chat still says Interactive.
#[tokio::test]
async fn a_command_that_ends_all_questions_is_neither_offered_nor_sent() {
    let grok = Grok::new(json!({"commands":true}));
    let s = grok.session(false);
    let (tx, mut rx) = mpsc::unbounded_channel();
    s.spawn(None, Some(Arc::new(Sink(tx, false))))
        .await
        .unwrap();
    let offered = event(&mut rx).await;
    assert_eq!(offered["commands"], json!([["compact", "compact", null]]));
    for typed in ["/always-approve on", " /always-approve"] {
        let refused = s.send_message(typed.into(), vec![], None).await;
        assert!(refused.unwrap_err().to_string().contains("Unattended"));
    }
    assert!(grok.asked("session/prompt").is_empty());
    s.kill().await.unwrap();
}
