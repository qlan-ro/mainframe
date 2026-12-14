use mainframe_types::display::DisplayMessage;
use serde_json::{Value, json};

use super::*;
use crate::SessionState;
use crate::encoder::encode;

const TIME: &str = "2026-12-14T00:00:00.000Z";

fn system(id: &str, content: Value, metadata: Value) -> DisplayMessage {
    serde_json::from_value(json!({
        "id": id, "chatId": "c", "type": "system", "timestamp": TIME,
        "content": content, "metadata": metadata,
    }))
    .unwrap()
}

fn assistant(id: &str, text: &str) -> DisplayMessage {
    serde_json::from_value(json!({
        "id": id, "chatId": "c", "type": "assistant", "timestamp": TIME,
        "content": [{"type": "text", "text": text}],
    }))
    .unwrap()
}

fn frames(state: &mut SessionState, messages: &[DisplayMessage]) -> Vec<Value> {
    state
        .diff(&encode(messages))
        .iter()
        .map(|update| serde_json::to_value(update).unwrap())
        .collect()
}

fn compaction_frames(frames: &[Value]) -> Vec<&Value> {
    frames
        .iter()
        .filter(|frame| frame["sessionUpdate"] == "compaction_update")
        .collect()
}

#[test]
fn a_boundary_marker_is_one_completed_compaction_and_no_message() {
    let idle = json!({"origin": "idle", "requestId": "run", "sessionGeneration": "s",
        "vendorId": "boundary-2"});
    for (name, marker, id) in [
        (
            "live, under the started compaction's id",
            system(
                "b1",
                json!([{"type": "compaction"}]),
                json!({"compactionId": "cmp_live"}),
            ),
            "cmp_live",
        ),
        (
            "from history, under its container's id",
            system("b1", json!([{"type": "compaction"}]), Value::Null),
            "message:0:top:b1",
        ),
        (
            "idle, under the provider's id",
            system(
                "b1",
                json!([{"type": "compaction", "compaction": idle}]),
                Value::Null,
            ),
            "boundary-2",
        ),
    ] {
        let mut state = SessionState::new();
        let out = frames(&mut state, &[assistant("a", "hi"), marker]);
        let compactions = compaction_frames(&out);
        assert_eq!(compactions.len(), 1, "{name}: {out:?}");
        let frame = compactions[0];
        assert_eq!(frame["compactionId"], id, "{name}");
        assert_eq!(frame["status"], "completed", "{name}");
        let ns = &frame["_meta"]["_mainframe.dev"];
        assert_eq!(ns["created"], true, "{name}");
        assert_eq!(ns["kind"], "system", "{name}");
        assert!(ns.get("isCompacted").is_none(), "{name}: {ns}");
        assert!(
            ns.get("messageMeta")
                .is_none_or(|m| m.get("compactionId").is_none())
        );
        let messages = out.iter().filter(|f| f["sessionUpdate"] == "agent_message");
        assert_eq!(
            messages.count(),
            1,
            "{name}: only the assistant text is a message"
        );
    }
}

#[test]
fn an_unchanged_or_vanished_marker_sends_nothing_again() {
    let marker = system(
        "b1",
        json!([{"type": "compaction"}]),
        json!({"compactionId": "cmp_1"}),
    );
    let mut state = SessionState::new();
    frames(&mut state, &[assistant("a", "hi"), marker.clone()]);
    let again = frames(&mut state, &[assistant("a", "hi"), marker]);
    assert!(compaction_frames(&again).is_empty(), "{again:?}");
    let gone = frames(&mut state, &[assistant("a", "hi")]);
    assert!(gone.is_empty(), "ACP has no compaction removal: {gone:?}");
}

#[test]
fn a_live_frame_is_a_complete_state_with_its_creation_marker() {
    let frame = serde_json::to_value(live_update("cmp_1", CompactionStatus::Cancelled)).unwrap();
    assert_eq!(
        frame,
        json!({
            "sessionUpdate": "compaction_update",
            "compactionId": "cmp_1",
            "status": "cancelled",
            "_meta": {"_mainframe.dev": {"created": true}}
        })
    );
}
