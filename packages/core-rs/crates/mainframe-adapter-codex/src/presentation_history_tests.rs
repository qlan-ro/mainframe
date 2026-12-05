use crate::presentation_history::convert_turns;
use crate::types::ThreadReadTurn;
use mainframe_types::transcript_presentation::*;
use serde_json::json;
use std::collections::HashMap;
#[test]
fn explicit_history_turns_preserve_source_context_without_changing_content() {
    let turns:Vec<ThreadReadTurn>=serde_json::from_value(json!([
        {"id":"one","status":"completed","startedAt":10,"completedAt":12,"durationMs":1900,"items":[
            {"type":"agentMessage","id":"comment","text":"🦀work","phase":"commentary"},
            {"type":"agentMessage","id":"final","text":"done","phase":"final_answer"}]},
        {"id":"two","status":"interrupted","items":[{"type":"agentMessage","id":"stopped","text":"partial","phase":"final_answer"}]}
    ])).unwrap();
    let mut messages = convert_turns(&turns, "thread", &Default::default(), &HashMap::new());
    let contexts: Vec<TranscriptPresentation> = messages
        .iter()
        .map(|m| {
            serde_json::from_value(m.metadata.as_ref().unwrap()[PRESENTATION_CONTEXT_KEY].clone())
                .unwrap()
        })
        .collect();
    assert_eq!(contexts[0].phase, Some(PresentationPhase::Commentary));
    assert!(contexts[1].final_eligible);
    assert_eq!(contexts[1].state, PresentationState::Completed);
    assert_eq!(
        contexts[1].timing.as_ref().unwrap().started_at_ms,
        Some(10000)
    );
    assert_eq!(contexts[2].state, PresentationState::Cancelled);
    assert_ne!(contexts[0].turn_id, contexts[2].turn_id);
    let all: Vec<_> = turns.into_iter().flat_map(|t| t.items).collect();
    let legacy = crate::history_convert::convert_thread_items(
        &all,
        "thread",
        &HashMap::new(),
        &HashMap::new(),
    );
    for (m, l) in messages.iter_mut().zip(&legacy) {
        m.metadata = None;
        m.timestamp = l.timestamp.clone();
    }
    assert_eq!(messages, legacy);
}
#[test]
fn old_schema_and_malformed_optional_fields_keep_text_visible() {
    for extras in [
        json!({}),
        json!({"phase":false}),
        json!({"phase":"final_answer","delivery":"async"}),
        json!({"phase":"final_answer","questions":{}}),
    ] {
        let mut item = json!({"id":"text","type":"agentMessage","text":"visible"});
        item.as_object_mut()
            .unwrap()
            .extend(extras.as_object().unwrap().clone());
        let turns: Vec<ThreadReadTurn> =serde_json::from_value(json!([{"id":"turn","status":"completed","startedAt":-1,"completedAt":"bad","items":[item]}])).unwrap();
        let messages = convert_turns(&turns, "thread", &Default::default(), &HashMap::new());
        assert_eq!(json!(messages[0].content)[0]["text"], "visible");
        let p: TranscriptPresentation = serde_json::from_value(
            messages[0].metadata.as_ref().unwrap()[PRESENTATION_CONTEXT_KEY].clone(),
        )
        .unwrap();
        assert!(!p.final_eligible);
        assert!(p.timing.is_none());
    }
}
#[test]
fn ambiguous_reused_source_ids_have_no_foldable_history_context() {
    let turns: Vec<ThreadReadTurn> =serde_json::from_value(json!([
        {"id":"one","status":"completed","items":[{"id":"same","type":"agentMessage","text":"one","phase":"final_answer"}]},
        {"id":"two","status":"completed","items":[{"id":"same","type":"agentMessage","text":"two","phase":"final_answer"}]}
    ])).unwrap();
    let messages = convert_turns(&turns, "thread", &Default::default(), &HashMap::new());
    assert_eq!(messages.len(), 2);
    assert!(messages.iter().all(|m| m.metadata.is_none()));
}
#[test]
fn flattened_child_history_keeps_content_without_borrowing_parent_turn_context() {
    let turns: Vec<ThreadReadTurn> =serde_json::from_value(json!([{"id":"turn","status":"completed","items":[
        {"type":"subAgentActivity","id":"activity","kind":"started","agentThreadId":"child","agentPath":"/root/child"}
    ]}])).unwrap();
    let children = crate::history_load::Children {
        rollout_briefs: None,
        items: HashMap::from([(
            "child".into(),
            serde_json::from_value(json!([
                {"id":"child-final","type":"agentMessage","text":"child done","phase":"final_answer"}
            ]))
            .unwrap(),
        )]),
        turns: HashMap::new(),
    };
    let messages = convert_turns(&turns, "thread", &children, &HashMap::new());
    // The card opened in the parent's turn, as live opens it (#467): its
    // message carries that context, scoped to the parent's own blocks
    // (`parentToolUseId` unset), so the child's blocks borrow none of it.
    for message in messages.iter().filter(|m| m.metadata.is_some()) {
        let p: TranscriptPresentation = serde_json::from_value(
            message.metadata.as_ref().unwrap()[PRESENTATION_CONTEXT_KEY].clone(),
        )
        .unwrap();
        assert!(p.parent_tool_use_id.is_none());
        assert!(!p.final_eligible);
    }
    assert!(
        messages
            .iter()
            .flat_map(|m| &m.content)
            .any(|b| json!(b)["text"] == "child done")
    );
}
/// A child read through `thread/read` keeps its turns: each step carries its
/// own thread's turn under the card, as the live path stamps it (#467).
#[test]
fn a_child_read_with_its_turns_stamps_each_step_with_its_own_turn_under_the_card() {
    let turns: Vec<ThreadReadTurn> = serde_json::from_value(json!([{"id":"turn","status":"completed","items":[
        {"type":"subAgentActivity","id":"activity","kind":"started","agentThreadId":"child","agentPath":"/root/child"}
    ]}])).unwrap();
    let child_turns: Vec<ThreadReadTurn> =
        serde_json::from_value(json!([{"id":"child-turn","status":"completed","items":[
            {"id":"child-final","type":"agentMessage","text":"child done","phase":"final_answer"}
        ]}]))
        .unwrap();
    let children = crate::history_load::Children {
        rollout_briefs: None,
        items: HashMap::from([("child".into(), child_turns[0].items.clone())]),
        turns: HashMap::from([("child".into(), child_turns)]),
    };
    let messages = convert_turns(&turns, "thread", &children, &HashMap::new());
    let step = messages
        .iter()
        .find(|m| m.id == "child-final")
        .expect("its own message");
    let p: TranscriptPresentation =
        serde_json::from_value(step.metadata.as_ref().unwrap()[PRESENTATION_CONTEXT_KEY].clone())
            .unwrap();
    assert_eq!(p.turn_id, json!(["child", "child-turn"]).to_string());
    assert_eq!(p.parent_tool_use_id.as_deref(), Some("activity"));
    assert!(json!(step.content[0])["parentToolUseId"] == "activity");
}
/// Two children whose steps share an id each keep their own turn and card:
/// presentation is looked up within the child alone (#467).
#[test]
fn children_sharing_a_step_id_each_keep_their_own_turn_and_card() {
    let turns: Vec<ThreadReadTurn> = serde_json::from_value(json!([{"id":"turn","status":"completed","items":[
        {"type":"subAgentActivity","id":"card-a","kind":"started","agentThreadId":"child-a","agentPath":"/root/a"},
        {"type":"subAgentActivity","id":"card-b","kind":"started","agentThreadId":"child-b","agentPath":"/root/b"}
    ]}])).unwrap();
    let mut children = crate::history_load::Children::default();
    for (child, text) in [("child-a", "a done"), ("child-b", "b done")] {
        let child_turns: Vec<ThreadReadTurn> = serde_json::from_value(json!([{
            "id": format!("{child}-turn"), "status": "completed",
            "items": [{"id":"same","type":"agentMessage","text":text,"phase":"final_answer"}]
        }]))
        .unwrap();
        children
            .items
            .insert(child.into(), child_turns[0].items.clone());
        children.turns.insert(child.into(), child_turns);
    }
    let messages = convert_turns(&turns, "thread", &children, &HashMap::new());
    for (child, card, text) in [
        ("child-a", "card-a", "a done"),
        ("child-b", "card-b", "b done"),
    ] {
        let step = messages
            .iter()
            .find(|m| m.content.iter().any(|b| json!(b)["text"] == text))
            .expect("the child's step");
        let p: TranscriptPresentation = serde_json::from_value(
            step.metadata.as_ref().unwrap()[PRESENTATION_CONTEXT_KEY].clone(),
        )
        .unwrap();
        assert_eq!(
            p.turn_id,
            json!([child, format!("{child}-turn")]).to_string()
        );
        assert_eq!(p.parent_tool_use_id.as_deref(), Some(card));
    }
}
#[test]
fn reloaded_turns_without_visible_user_items_stay_in_separate_containers() {
    let turns: Vec<ThreadReadTurn> = serde_json::from_value(json!([
        {"id":"one","status":"completed","items":[
            {"type":"userMessage","id":"u1","content":[{"type":"text","text":""}]},
            {"type":"agentMessage","id":"a1","text":"Checking.","phase":"commentary"},
            {"type":"commandExecution","id":"c1","command":"true","aggregatedOutput":"ok","status":"completed","exitCode":0},
            {"type":"agentMessage","id":"a2","text":"Done.","phase":"final_answer"}]},
        {"id":"two","status":"completed","items":[
            {"type":"userMessage","id":"u2","content":[]},
            {"type":"agentMessage","id":"b1","text":"Second turn.","phase":"final_answer"}]}
    ]))
    .unwrap();
    let messages = convert_turns(&turns, "thread", &Default::default(), &HashMap::new());
    assert!(
        messages
            .iter()
            .all(|m| m.r#type != mainframe_types::chat::ChatMessageType::User)
    );
    let display = mainframe_display::display_pipeline::prepare_messages_for_client(&messages, None);
    let containers: Vec<_> = display
        .iter()
        .map(|m| {
            json!(m.content)
                .as_array()
                .unwrap()
                .iter()
                .map(|block| {
                    block["text"]
                        .as_str()
                        .unwrap_or(block["type"].as_str().unwrap())
                        .to_string()
                })
                .collect::<Vec<_>>()
        })
        .collect();
    assert_eq!(
        containers,
        [
            vec!["Checking.", "tool_call", "Done."],
            vec!["Second turn."]
        ]
    );
    let result = &json!(display[0].content)[1]["result"];
    assert_eq!(result["content"], "ok");
}

#[test]
fn only_later_user_items_in_the_same_turn_are_steered() {
    let turns: Vec<ThreadReadTurn> = serde_json::from_value(json!([
        {"id":"one","status":"completed","items":[
            {"type":"userMessage","id":"first","text":"start"},
            {"type":"agentMessage","id":"comment","text":"working"},
            {"type":"userMessage","id":"steer","text":"also check this"},
            {"type":"agentMessage","id":"final","text":"done"}]},
        {"id":"two","status":"completed","items":[
            {"type":"userMessage","id":"queued","clientId":"queue-id","text":"next"}]}
    ]))
    .unwrap();
    let messages = convert_turns(&turns, "thread", &Default::default(), &HashMap::new());
    let steered: Vec<_> = messages
        .iter()
        .filter(|m| m.metadata.as_ref().and_then(|meta| meta.get("steered")) == Some(&json!(true)))
        .map(|m| m.id.as_str())
        .collect();
    assert_eq!(steered, ["steer"]);
    // A prompt keeps the id the daemon sent it under (its clientId, #467).
    let queued = messages.iter().find(|m| m.id == "queue-id").unwrap();
    assert_eq!(
        queued.metadata.as_ref().unwrap()["providerInputUuid"],
        "queue-id"
    );
}

#[test]
fn interrupted_history_keeps_an_unfinished_command_open() {
    let turns: Vec<ThreadReadTurn> = serde_json::from_value(json!([{
        "id":"turn","status":"interrupted","items":[
            {"type":"commandExecution","id":"command","command":"sleep 60","status":"inProgress"},
            {"type":"agentMessage","id":"partial","text":"Partial answer"}
        ]
    }]))
    .unwrap();
    let messages = convert_turns(&turns, "thread", &Default::default(), &HashMap::new());
    assert_eq!(messages.len(), 2);
    assert!(messages.iter().all(|m| {
        m.metadata.as_ref().unwrap()[PRESENTATION_CONTEXT_KEY]["state"] == "cancelled"
    }));
}
