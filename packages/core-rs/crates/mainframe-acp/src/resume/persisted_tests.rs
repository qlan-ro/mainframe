use super::*;
use mainframe_types::acp::diff_meta::DiffMeta;
use mainframe_types::acp::extensions::StructuredDiff;
use mainframe_types::acp::tool_call::{Diff, ToolCallContent};

fn fidelity(item: &EncodedItem) -> &StructuredDiff {
    let EncodedItem::ToolCall { content, .. } = item else {
        panic!("expected an Edit tool call");
    };
    let [
        ToolCallContent::Diff(Diff {
            meta: Some(DiffMeta::Fidelity(diff)),
            ..
        }),
    ] = content.as_slice()
    else {
        panic!("expected typed diff metadata in the saved tail");
    };
    diff
}

#[test]
fn warm_tail_replay_shares_diff_text_and_hunks() {
    let saved = json!({
        "containers": [[{"ToolCall": {
            "id": "tool:edit", "title": "Edit", "kind": "edit", "status": "completed",
            "raw_input": {}, "content": [{"type": "diff", "changes": [], "_meta": {
                "_mainframe.dev": {
                    "originalFile": "before\n",
                    "modifiedFile": "after\n",
                    "structuredPatch": [{
                        "oldStart": 1, "oldLines": 1, "newStart": 1, "newLines": 1,
                        "lines": ["-before", "+after"]
                    }]
                }
            }}]
        }}]],
        "preview_ids": [],
        "history": {"hasMore": false}
    });
    let tail: PreparedHistoryTail =
        serde_json::from_slice(&serde_json::to_vec(&saved).unwrap()).unwrap();
    let (_, replay) = tail.replay(None, None);
    let stored = fidelity(&replay.containers[0][0]);
    let replayed = fidelity(&replay.items[0]);
    assert!(stored.structured_patch.ptr_eq(&replayed.structured_patch));
    assert!(
        stored
            .original_file
            .as_ref()
            .unwrap()
            .ptr_eq(replayed.original_file.as_ref().unwrap())
    );
    assert!(
        stored
            .modified_file
            .as_ref()
            .unwrap()
            .ptr_eq(replayed.modified_file.as_ref().unwrap())
    );
}
