use serde_json::json;

use super::super::content::{ContentBlock, ContentChunk};
use super::super::update::{IdleStateUpdate, SessionState, SessionUpdate, StopReason};
use super::*;

fn wire(update: &SessionUpdate) -> serde_json::Value {
    serde_json::to_value(update).unwrap()
}

#[test]
fn announcement_mirrors_state_and_omits_unset_fields() {
    let update = SessionUpdate::SubagentUpdate(SubagentUpdate {
        session_id: "root/agent/call_1".into(),
        title: Some(Some("Find the flaky test".into())),
        state: Some(Some(SessionState::Idle(IdleStateUpdate {
            stop_reason: Some(StopReason::EndTurn),
            ..IdleStateUpdate::default()
        }))),
        ..SubagentUpdate::default()
    });
    assert_eq!(
        wire(&update),
        json!({
            "sessionUpdate": "subagent_update",
            "sessionId": "root/agent/call_1",
            "title": "Find the flaky test",
            "state": { "state": "idle", "stopReason": "end_turn" }
        })
    );
}

#[test]
fn patch_fields_keep_null_apart_from_omitted() {
    let cleared: SessionUpdate = serde_json::from_value(json!({
        "sessionUpdate": "subagent_update",
        "sessionId": "c",
        "state": null
    }))
    .unwrap();
    let SessionUpdate::SubagentUpdate(cleared) = cleared else {
        panic!("not a subagent update");
    };
    assert_eq!(cleared.state, Some(None));
    assert_eq!(cleared.title, None);
    let back = wire(&SessionUpdate::SubagentUpdate(cleared));
    assert_eq!(back["state"], serde_json::Value::Null);
    assert!(back.get("title").is_none());
}

#[test]
fn session_message_and_chunk_use_their_schema_tags() {
    let message = SessionUpdate::SessionMessage(SessionMessage {
        message_id: "prompt:call_1".into(),
        sender_session_id: Some(Some("root".into())),
        recipient_session_id: Some(Some("root/agent/call_1".into())),
        content: Some(Some(vec![ContentBlock::Text {
            text: "Find it".into(),
            meta: None,
        }])),
        meta: None,
    });
    assert_eq!(
        wire(&message),
        json!({
            "sessionUpdate": "session_message",
            "messageId": "prompt:call_1",
            "senderSessionId": "root",
            "recipientSessionId": "root/agent/call_1",
            "content": [{ "type": "text", "text": "Find it" }]
        })
    );
    let chunk = SessionUpdate::SessionMessageChunk(ContentChunk {
        message_id: "m".into(),
        content: ContentBlock::Text {
            text: "more".into(),
            meta: None,
        },
        meta: None,
    });
    assert_eq!(wire(&chunk)["sessionUpdate"], "session_message_chunk");
}

#[test]
fn unknown_state_round_trips() {
    let update = SessionUpdate::StateUpdate(SessionState::Unknown(UnknownStateUpdate::default()));
    let value = wire(&update);
    assert_eq!(
        value,
        json!({ "sessionUpdate": "state_update", "state": "unknown" })
    );
    assert_eq!(
        serde_json::from_value::<SessionUpdate>(value).unwrap(),
        update
    );
}
