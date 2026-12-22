//! The streaming mark, and an answer after a tool as clients receive it.

use mainframe_types::acp::update::SessionUpdate;

use super::*;
use crate::encoder::delta::EncodedDelta;
use crate::session_state::SessionState;

#[test]
fn only_the_open_segment_of_the_newest_sent_container_streams() {
    let queued = |id| container(id, "user", json!([text("later")]), json!({"queued": true}));
    for (kind, content, streamed) in [
        (
            StreamingLeafKind::Text,
            json!([text("A"), read("1"), text("B")]),
            "message:1:top:m",
        ),
        (
            StreamingLeafKind::Thinking,
            json!([text("A"), thinking("hmm")]),
            "thought:0:top:m",
        ),
    ] {
        let messages = [
            container("before", "assistant", json!([text("done")]), Value::Null),
            queued("q1"),
            container("m", "assistant", content, Value::Null),
            queued("q2"),
        ];
        let live = encode_containers(&messages, Some(kind));
        let sizes: Vec<bool> = live.iter().map(Vec::is_empty).collect();
        assert_eq!(
            sizes,
            [false, true, false, true],
            "queued prompts are not sent"
        );
        let mut items = wire(&live.concat());
        let mut marked = Vec::new();
        for item in &mut items {
            if item["meta"].as_object_mut().unwrap().remove("streaming") == Some(json!(true)) {
                marked.push(item["id"].clone());
            }
        }
        assert_eq!(marked, [streamed]);
        assert_eq!(
            items,
            wire(&encode(&messages)),
            "{streamed}: a commit only drops the mark"
        );
    }
}

#[test]
fn a_send_appears_only_once_inserted_under_the_id_its_prompt_answers_with() {
    let image = json!({"type": "image", "mediaType": "image/png", "data": "iVBOR"});
    let send = |metadata| {
        container(
            "u1",
            "user",
            json!([text("Run it"), image.clone()]),
            metadata,
        )
    };
    for hidden in [json!({"provisional": true}), json!({"queued": true})] {
        assert!(
            encode_container(&send(hidden.clone()), None).is_empty(),
            "{hidden}"
        );
    }
    let inserted = encode_container(&send(Value::Null), None);
    let answered = crate::prompt::prompt_response("u1");
    assert_eq!(inserted.len(), 1);
    assert_eq!(answered["messageId"], inserted[0].id());
}

/// The container of a call that may have run, then an answer in `state`.
fn tool_first(id: &str, done: bool, answer: Option<(&str, &str)>) -> DisplayMessage {
    let mut call = read("exec");
    if done {
        call["result"] = json!({"content": "fixture", "isError": false});
    }
    let source = |index: usize, state: &str| {
        json!({"path": [index], "sourceMessageId": format!("s{index}"), "sourceBlockIndex": 0,
            "presentation": {"version": 1, "provider": "codex", "turnId": "t",
                "state": state, "finalEligible": index == 1}})
    };
    let mut content = vec![call];
    let mut sources = vec![source(0, "completed")];
    if let Some((words, state)) = answer {
        content.push(text(words));
        sources.push(source(1, state));
    }
    let metadata = json!({"presentationSources": {"version": 1, "sources": sources}});
    container(id, "assistant", json!(content), metadata)
}

/// What an update says: its item, status, content, and how its source stands.
fn said_by(update: &SessionUpdate) -> Value {
    let update = serde_json::to_value(update).unwrap();
    let id = update.get("toolCallId").unwrap_or(&update["messageId"]);
    let ns = &update["_meta"][MAINFRAME_META_NAMESPACE];
    let source = &ns["presentationSources"]["sources"][0]["presentation"]["state"];
    json!([
        id,
        update["status"],
        update["content"],
        source,
        ns["streaming"]
    ])
}

#[test]
fn an_answer_after_a_tool_reaches_a_live_client_under_one_id() {
    // A container may share its id with its call.
    for id in ["exec", "distinct"] {
        let answer = format!("message:0:top:{id}");
        let mut state = SessionState::new();
        state.seed_containers(&encode_containers(&[tool_first(id, false, None)], None));
        let fixture = [json!({"type": "content", "content": text("fixture")})];
        for (said, status, expected) in [
            (
                "Final",
                "running",
                json!([
                    ["tool:exec", "completed", fixture, "completed", null],
                    [answer, null, [text("Final")], "running", true]
                ]),
            ),
            (
                "Final answer",
                "running",
                json!([
                    [answer, null, null, "running", true],
                    [answer, null, text(" answer"), null, null]
                ]),
            ),
            (
                "Final answer",
                "completed",
                json!([
                    ["tool:exec", null, null, "completed", null],
                    [answer, null, null, "completed", null]
                ]),
            ),
        ] {
            let message = tool_first(id, true, Some((said, status)));
            let streaming = (status == "running").then_some(StreamingLeafKind::Text);
            let delta = EncodedDelta {
                full: false,
                changes: vec![(0, encode_containers(&[message], streaming).concat())],
                len: 1,
            };
            let updates = state.apply(&delta, || panic!("seeded"));
            let updates: Vec<Value> = updates.iter().map(said_by).collect();
            assert_eq!(json!(updates), expected, "{id}: {said} {status}");
        }
    }
}

/// The desktop pins the same fixture (`acp-tool-first-replay.test.ts`).
#[test]
fn compaction_replay_matches_shared_client_fixture() {
    let messages: Vec<DisplayMessage> =
        serde_json::from_str(include_str!("../fixtures/tool-first-display.json")).unwrap();
    let items: Vec<EncodedItem> = messages
        .iter()
        .flat_map(|message| encode_container(message, None))
        .collect();
    let expected: Value =
        serde_json::from_str(include_str!("../fixtures/tool-first-replay.json")).unwrap();
    let updates = SessionState::new().diff(&items);
    assert_eq!(serde_json::to_value(updates).unwrap(), expected);
}
