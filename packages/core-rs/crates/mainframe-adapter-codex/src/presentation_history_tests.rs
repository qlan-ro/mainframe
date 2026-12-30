use crate::history_load::Children;
use crate::presentation_history::convert_turns;
use crate::types::ThreadReadTurn;
use mainframe_types::chat::{ChatMessage, ChatMessageType};
use mainframe_types::transcript_presentation::*;
use serde_json::{Value, json};
use std::collections::HashMap;

fn parse(turns: Value) -> Vec<ThreadReadTurn> {
    serde_json::from_value(turns).unwrap()
}

fn convert(turns: Value) -> Vec<ChatMessage> {
    convert_turns(
        &parse(turns),
        "thread",
        &Children::default(),
        &HashMap::new(),
    )
}

fn context(message: &ChatMessage) -> Option<TranscriptPresentation> {
    let context = message.metadata.as_ref()?.get(PRESENTATION_CONTEXT_KEY)?;
    Some(serde_json::from_value(context.clone()).unwrap())
}

#[test]
fn explicit_history_turns_preserve_source_context_without_changing_content() {
    let turns = json!([
        {"id":"one","status":"completed","startedAt":10,"completedAt":12,"durationMs":1900,"items":[
            {"type":"agentMessage","id":"comment","text":"🦀work","phase":"commentary"},
            {"type":"agentMessage","id":"final","text":"done","phase":"final_answer"}]},
        {"id":"two","status":"interrupted","items":[
            {"type":"commandExecution","id":"unfinished","command":"sleep 60","status":"inProgress"},
            {"type":"agentMessage","id":"stopped","text":"partial","phase":"final_answer"}]}
    ]);
    let mut messages = convert(turns.clone());
    let contexts: Vec<_> = messages.iter().map(|m| context(m).unwrap()).collect();
    let [comment, last, unfinished, stopped] = &contexts[..] else {
        panic!("an unfinished command gains no result: {messages:?}");
    };
    assert_eq!(comment.phase, Some(PresentationPhase::Commentary));
    assert!(last.final_eligible);
    assert_eq!(last.state, PresentationState::Completed);
    assert_eq!(last.timing.as_ref().unwrap().started_at_ms, Some(10000));
    for cancelled in [unfinished, stopped] {
        assert_eq!(cancelled.state, PresentationState::Cancelled);
        assert_ne!(cancelled.turn_id, comment.turn_id);
    }

    let items: Vec<_> = parse(turns).into_iter().flat_map(|t| t.items).collect();
    let none = &HashMap::new();
    let plain =
        crate::history_convert::convert_thread_items(&items, "thread", none, &HashMap::new());
    for (message, plain) in messages.iter_mut().zip(&plain) {
        message.metadata = None;
        message.timestamp = plain.timestamp.clone();
    }
    assert_eq!(messages, plain);
}

#[test]
fn a_reloaded_message_shows_when_its_turn_ran() {
    let messages = convert(json!([
        {"id":"one","status":"completed","startedAt":1_790_323_200,"completedAt":1_790_323_290,"items":[
            {"type":"userMessage","id":"ask","content":[{"type":"text","text":"Fix it"}]},
            {"type":"commandExecution","id":"run","command":"ls","status":"completed","aggregatedOutput":"a"},
            {"type":"fileChange","id":"edit","status":"completed","changes":[{"path":"a","kind":{"type":"add"},"diff":"x"}]},
            {"type":"userMessage","id":"steer","content":[{"type":"text","text":"Faster"}]},
            {"type":"agentMessage","id":"done","text":"Done"}]},
        {"id":"two","status":"inProgress","startedAt":1_790_326_800,"items":[
            {"type":"userMessage","id":"next","content":[{"type":"text","text":"And now?"}]},
            {"type":"agentMessage","id":"working","text":"Working"}]},
        {"id":"three","status":"completed","items":[
            {"type":"userMessage","id":"undated","content":[{"type":"text","text":"When?"}]}]}
    ]));
    let undated = messages.last().unwrap();
    assert!(
        undated
            .metadata
            .as_ref()
            .unwrap()
            .contains_key("timeUnknown")
    );
    let (start, end) = ("2026-09-25T08:00:00.000Z", "2026-09-25T08:01:30.000Z");
    let second = "2026-09-25T09:00:00.000Z";
    for message in &messages[..messages.len() - 1] {
        let expected = match message.id.as_str() {
            "ask" => start,
            "next" | "working" => second,
            _ => end,
        };
        assert_eq!(message.timestamp, expected, "{}", message.id);
    }
    assert!(messages.len() > 7, "each step has its own messages");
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
        let fields = extras.as_object().unwrap().clone();
        item.as_object_mut().unwrap().extend(fields);
        let turn = json!({"id":"turn","status":"completed","startedAt":-1,"completedAt":"bad","items":[item]});
        let messages = convert(json!([turn]));
        assert_eq!(json!(messages[0].content)[0]["text"], "visible", "{extras}");
        let context = context(&messages[0]).unwrap();
        assert!(!context.final_eligible, "{extras}");
        assert!(context.timing.is_none(), "{extras}");
    }
}

#[test]
fn ambiguous_reused_source_ids_have_no_foldable_history_context() {
    let turn = |id: &str| json!({"id":id,"status":"completed","startedAt":10,"items":[{"id":"same","type":"agentMessage","text":id,"phase":"final_answer"}]});
    let messages = convert(json!([turn("one"), turn("two")]));
    assert_eq!(messages.len(), 2);
    assert!(messages.iter().all(|m| m.metadata.is_none()));
}

/// The card opens in the parent's turn, as live opens it (#467). A child
/// without turns of its own borrows none of that context.
#[test]
fn flattened_child_history_keeps_content_without_borrowing_parent_turn_context() {
    let card = json!({"type":"subAgentActivity","id":"activity","kind":"started","agentThreadId":"child","agentPath":"/root/child"});
    let step = json!([{"id":"child-final","type":"agentMessage","text":"child done","phase":"final_answer"}]);
    let children = Children {
        items: [("child".into(), serde_json::from_value(step).unwrap())].into(),
        ..Children::default()
    };
    let parent = parse(json!([{"id":"turn","status":"completed","items":[card]}]));
    let messages = convert_turns(&parent, "thread", &children, &HashMap::new());
    for context in messages.iter().filter_map(context) {
        assert!(context.parent_tool_use_id.is_none());
        assert!(!context.final_eligible);
    }
    let mut blocks = messages.iter().flat_map(|m| &m.content);
    assert!(blocks.any(|b| json!(b)["text"] == "child done"));
}

#[test]
fn reloaded_turns_without_visible_user_items_stay_in_separate_containers() {
    let messages = convert(json!([
        {"id":"one","status":"completed","items":[
            {"type":"userMessage","id":"u1","content":[{"type":"text","text":""}]},
            {"type":"agentMessage","id":"a1","text":"Checking.","phase":"commentary"},
            {"type":"commandExecution","id":"c1","command":"true","aggregatedOutput":"ok","status":"completed","exitCode":0},
            {"type":"agentMessage","id":"a2","text":"Done.","phase":"final_answer"}]},
        {"id":"two","status":"completed","items":[
            {"type":"userMessage","id":"u2","content":[]},
            {"type":"agentMessage","id":"b1","text":"Second turn.","phase":"final_answer"}]}
    ]));
    assert!(messages.iter().all(|m| m.r#type != ChatMessageType::User));
    let display = mainframe_display::display_pipeline::prepare_messages_for_client(&messages, None);
    let containers: Vec<Value> = display.iter().map(|m| json!(m.content)).collect();
    let [first, second] = &containers[..] else {
        panic!("one container per turn: {containers:?}");
    };
    assert_eq!(first[0]["text"], "Checking.");
    assert_eq!(first[1]["type"], "tool_call");
    assert_eq!(first[1]["result"]["content"], "ok");
    assert_eq!(first[2]["text"], "Done.");
    assert_eq!(second[0]["text"], "Second turn.");
    let lengths = [first, second].map(|blocks| blocks.as_array().unwrap().len());
    assert_eq!(lengths, [3, 1]);
}

#[test]
fn only_later_user_items_in_the_same_turn_are_steered() {
    let messages = convert(json!([
        {"id":"one","status":"completed","items":[
            {"type":"userMessage","id":"first","text":"start"},
            {"type":"agentMessage","id":"comment","text":"working"},
            {"type":"userMessage","id":"steer","text":"also check this"},
            {"type":"agentMessage","id":"final","text":"done"}]},
        {"id":"two","status":"completed","items":[
            {"type":"userMessage","id":"queued","clientId":"queue-id","text":"next"}]}
    ]));
    let meta = |m: &ChatMessage, key: &str| m.metadata.as_ref()?.get(key).cloned();
    let steered = messages
        .iter()
        .filter(|m| meta(m, "steered") == Some(json!(true)));
    let steered: Vec<_> = steered.map(|m| m.id.as_str()).collect();
    assert_eq!(steered, ["steer"]);
    // A prompt keeps the id the daemon sent it under (its clientId, #467).
    let queued = messages.iter().find(|m| m.id == "queue-id").unwrap();
    assert_eq!(meta(queued, "providerInputUuid"), Some(json!("queue-id")));
}
