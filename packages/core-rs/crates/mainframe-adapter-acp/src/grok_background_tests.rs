//! What Grok does outside the turn the person started.
use super::*;

/// The turn its words belong to, the same while they stream.
async fn says(rx: &mut UnboundedReceiver<Value>, text: &str) -> Value {
    let partial = event(rx).await;
    assert_eq!(partial["partial"], text);
    let said = event(rx).await;
    assert_eq!(said["text"], text);
    assert_eq!(partial["group"], said["group"]);
    assert_eq!(event(rx).await, "success");
    said["group"].clone()
}

#[tokio::test]
async fn a_turn_grok_starts_by_itself_is_shown_and_ends() {
    let grok = Grok::new(json!({}));
    let (s, mut rx) = grok.start(json!({})).await;
    let seen = turn(s.as_ref(), &mut rx, "background", allow).await;
    // Its agents' requests are asked, but their calls and words are not the chat's.
    assert_eq!(gates(&seen), ["theirs", "theirs"]);
    assert!(
        seen.iter()
            .all(|e| e["type"] != "tool_use" && e["text"] != "not ours")
    );
    let before = seen.iter().find(|e| e["text"] == "I started an agent");
    let group = says(&mut rx, "The agent is done").await;
    assert!(group.is_string());
    assert_ne!(before.unwrap()["group"], group);
    assert_eq!(s.input_quiescence(), InputQuiescence::Quiet);
    let seen = turn(s.as_ref(), &mut rx, "edits", allow).await;
    assert_eq!(seen.last().unwrap(), "success");
    s.kill().await.unwrap();
}

#[tokio::test]
async fn starting_an_agent_is_asked_with_what_the_agent_will_do() {
    let grok = Grok::new(json!({}));
    let (s, mut rx) = grok.start(json!({})).await;
    let seen = turn(s.as_ref(), &mut rx, "tools", allow).await;
    let gate = seen
        .iter()
        .find(|e| e["toolUseId"] == "other" && e["requestId"].is_string())
        .unwrap();
    assert_eq!(gate["toolName"], "Subagent");
    assert_eq!(gate["input"], json!({"description":"Look around"}));
    s.kill().await.unwrap();
}

#[tokio::test]
async fn an_agent_s_request_is_asked_after_the_turn_and_survives_its_end() {
    for text in ["asks later", "still asks"] {
        let grok = Grok::new(json!({}));
        let (s, mut rx) = grok.start(json!({})).await;
        say(s.as_ref(), text).await;
        let mut seen = vec![];
        while seen.len() < 3 {
            seen.push(event(&mut rx).await);
        }
        assert!(seen.iter().any(|e| e == "success"), "{text}: {seen:#?}");
        let gate = seen.iter().find(|e| e["requestId"].is_string()).unwrap();
        assert_eq!(gate["apart"], "child");
        s.respond_to_permission(allow(gate)).await.unwrap();
        says(&mut rx, "The agent is done").await;
        s.kill().await.unwrap();
    }
}

#[tokio::test]
async fn unattended_approves_an_agent_s_request_after_the_turn() {
    let grok = Grok::new(json!({}));
    let (s, mut rx) = grok.start(json!({"permissionMode":"yolo"})).await;
    let seen = turn(s.as_ref(), &mut rx, "asks later", allow).await;
    assert!(gates(&seen).is_empty());
    says(&mut rx, "The agent is done").await;
    s.kill().await.unwrap();
}

/// Its words and its request come before the reply to the prompt whose turn is over.
#[tokio::test]
async fn a_turn_that_starts_while_another_ends_is_not_lost() {
    let grok = Grok::new(json!({}));
    let (s, mut rx) = grok.start(json!({})).await;
    say(s.as_ref(), "overlap").await;
    assert_eq!(event(&mut rx).await, "success");
    assert_eq!(event(&mut rx).await["partial"], "Right after");
    assert_eq!(event(&mut rx).await["text"], "Right after");
    assert_eq!(event(&mut rx).await["name"], "Bash");
    let gate = event(&mut rx).await;
    assert_eq!(gate["toolUseId"], "next");
    assert_eq!(event(&mut rx).await["context"], json!([64_000, 256_000]));
    assert_eq!(s.input_quiescence(), InputQuiescence::Busy);
    s.respond_to_permission(allow(&gate)).await.unwrap();
    assert_eq!(event(&mut rx).await, "success");
    assert_eq!(s.input_quiescence(), InputQuiescence::Quiet);
    s.kill().await.unwrap();
}

#[tokio::test]
async fn the_chat_hears_when_background_work_ends_even_if_no_turn_follows() {
    let grok = Grok::new(json!({}));
    let s = grok.session(false);
    let (tx, mut rx) = mpsc::unbounded_channel();
    let sink = Arc::new(Sink(tx, true));
    s.spawn(None, Some(sink)).await.unwrap();
    assert_eq!(event(&mut rx).await, "grok-session");

    turn(s.as_ref(), &mut rx, "server", allow).await;
    assert_eq!(event(&mut rx).await, "settled");
    assert_eq!(s.input_quiescence(), InputQuiescence::Quiet);
    assert_eq!(s.work_quiescence(), InputQuiescence::Busy);
    for (text, goes_on) in [("server ends", false), ("promise", true)] {
        turn(s.as_ref(), &mut rx, text, allow).await;
        assert_eq!(event(&mut rx).await, "settled");
        assert_eq!(event(&mut rx).await, "settled", "{text}");
        let waits = matches!(s.work_quiescence(), InputQuiescence::Settling(_));
        assert_eq!(waits, goes_on, "{text}");
    }
    s.kill().await.unwrap();
}
