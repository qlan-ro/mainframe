//! What a client holds after the live diffs, read by ACP's update grammar the
//! way client-core's `entity-patches.ts` does, must equal what a fresh replay
//! of the last snapshot gives it: content and `_meta` alike, with and without
//! the throttle in between.

use std::collections::BTreeMap;

use mainframe_types::acp::extensions::{ITEM_CREATED_META_KEY, MAINFRAME_META_NAMESPACE};
use mainframe_types::acp::tool_call::{ToolCallContent, ToolCallStatus, ToolKind};
use serde_json::{Map, json};

use super::reader_model::Reader;
use super::*;
use crate::encoder::{EncodedItem, ItemRole};
use crate::throttle::{Throttle, ThrottledFrame};

fn meta(value: Value) -> Option<Value> {
    (!value.is_null()).then_some(value)
}

fn text(text: &str) -> ContentBlock {
    ContentBlock::Text {
        text: text.to_string(),
        meta: None,
    }
}

fn message(content: Vec<ContentBlock>, value: Value) -> EncodedItem {
    EncodedItem::Message {
        id: "m".to_string(),
        role: ItemRole::Agent,
        content,
        meta: meta(value),
    }
}

fn thought(body: &str, value: Value) -> EncodedItem {
    EncodedItem::Thought {
        id: "m".to_string(),
        content: vec![text(body)],
        meta: meta(value),
    }
}

fn tool(status: ToolCallStatus, result: Option<&str>, value: Value) -> EncodedItem {
    EncodedItem::ToolCall {
        id: "t".to_string(),
        title: "Read".to_string(),
        kind: ToolKind::Read,
        status,
        raw_input: Value::Null,
        content: result
            .map(|body| ToolCallContent::Content {
                content: text(body),
            })
            .into_iter()
            .collect(),
        meta: meta(value),
    }
}

fn image() -> ContentBlock {
    ContentBlock::Image {
        data: "aGk=".into(),
        mime_type: "image/png".to_string(),
        uri: None,
        meta: None,
    }
}

fn rows() -> Vec<(&'static str, Vec<EncodedItem>)> {
    use ToolCallStatus::{Completed, InProgress};
    let msg = |body: &str, value| message(vec![text(body)], value);
    vec![
        (
            "message keys added across chunks",
            vec![
                msg("a", json!({"ns": {"c": 1}})),
                msg("ab", json!({"ns": {"c": 1}, "x": {"y": 1}})),
                msg(
                    "abc",
                    json!({"ns": {"c": 1, "streaming": true}, "x": {"y": 1}}),
                ),
            ],
        ),
        (
            "message key dropped while text grows",
            vec![
                msg("a", json!({"ns": {"c": 1}, "d": {"v": 1}})),
                msg("ab", json!({"ns": {"c": 1}})),
            ],
        ),
        (
            "message key dropped, content unchanged",
            vec![
                msg("a", json!({"ns": {"c": 1}, "d": {"v": 1}})),
                msg("a", json!({"ns": {"c": 1}})),
            ],
        ),
        (
            "message metadata cleared, content unchanged",
            vec![msg("a", json!({"d": {"v": 1}})), msg("a", Value::Null)],
        ),
        (
            "message full revision drops a key",
            vec![
                msg("abc", json!({"ns": {"c": 1}, "d": 1})),
                msg("xyz", json!({"ns": {"c": 1}})),
            ],
        ),
        (
            "message grows by text and an image with new metadata",
            vec![
                message(vec![text("a")], json!({"ns": {"c": 1}})),
                message(vec![text("ab"), image()], json!({"ns": {"c": 2}, "x": 1})),
            ],
        ),
        (
            "thought keys added across chunks",
            vec![
                thought("a", json!({"ns": {"c": 1}})),
                thought("ab", json!({"ns": {"c": 1}, "x": 1})),
                thought("abc", json!({"ns": {"c": 2}, "x": 1})),
            ],
        ),
        (
            "thought metadata cleared while text grows",
            vec![thought("a", json!({"d": 1})), thought("ab", Value::Null)],
        ),
        (
            "tool result lands and a key drops",
            vec![
                tool(
                    InProgress,
                    None,
                    json!({"ns": {"c": 1}, "timing": {"s": 1}}),
                ),
                tool(Completed, Some("done"), json!({"ns": {"c": 1}})),
            ],
        ),
        (
            "tool metadata cleared with its result",
            vec![
                tool(InProgress, None, json!({"d": 1})),
                tool(Completed, Some("done"), Value::Null),
            ],
        ),
    ]
}

fn created(update: &SessionUpdate) -> bool {
    let value = serde_json::to_value(update).unwrap();
    value["_meta"][MAINFRAME_META_NAMESPACE][ITEM_CREATED_META_KEY] == json!(true)
}

/// Each snapshot's frames, with any break of the two per-frame rules noted.
fn live_frames(snapshots: &[EncodedItem], problems: &mut Vec<String>) -> Vec<Vec<SessionUpdate>> {
    let mut state = SessionState::new();
    let mut batches = vec![state.diff(&snapshots[..1])];
    for snapshot in &snapshots[1..] {
        let frames = state.diff(std::slice::from_ref(snapshot));
        for frame in &frames {
            if created(frame) {
                problems.push(format!("a revision carries the creation marker: {frame:?}"));
            }
            if let SessionUpdate::AgentMessageChunk(chunk) | SessionUpdate::AgentThoughtChunk(chunk) =
                frame
                && chunk.meta.is_some()
            {
                problems.push(format!("a chunk carries item metadata: {frame:?}"));
            }
        }
        batches.push(frames);
    }
    batches
}

fn replayed(snapshot: &EncodedItem) -> BTreeMap<String, Map<String, Value>> {
    let mut reader = Reader::default();
    for frame in SessionState::new().diff(std::slice::from_ref(snapshot)) {
        reader.apply(&frame);
    }
    reader.settled()
}

/// The rows whose frames break a rule or leave the client off the replay.
fn failing_rows(deliver: impl Fn(Vec<Vec<SessionUpdate>>) -> Vec<SessionUpdate>) -> Vec<String> {
    let mut failing = Vec::new();
    for (name, snapshots) in rows() {
        let mut problems = Vec::new();
        let mut reader = Reader::default();
        for frame in deliver(live_frames(&snapshots, &mut problems)) {
            reader.apply(&frame);
        }
        let expected = replayed(snapshots.last().unwrap());
        if reader.settled() != expected {
            problems.push(format!("held {:?}, replay {expected:?}", reader.settled()));
        }
        if !problems.is_empty() {
            failing.push(format!("{name}: {}", problems.join("; ")));
        }
    }
    failing
}

#[test]
fn live_metadata_converges_on_the_replay() {
    let failing = failing_rows(|batches| batches.into_iter().flatten().collect());
    assert!(failing.is_empty(), "{failing:#?}");
}

#[test]
fn live_metadata_converges_through_the_throttle() {
    let failing = failing_rows(|batches| {
        let mut throttle = Throttle::new(100);
        let mut wire = Vec::new();
        for (at, frames) in batches.into_iter().enumerate() {
            for frame in frames {
                wire.extend(throttle.push(at as i64, frame));
            }
        }
        wire.extend(throttle.flush(1_000));
        wire.into_iter()
            .map(|frame| match frame {
                ThrottledFrame::Update(update) => update,
                other => panic!("only updates were pushed: {other:?}"),
            })
            .collect()
    });
    assert!(failing.is_empty(), "{failing:#?}");
}
