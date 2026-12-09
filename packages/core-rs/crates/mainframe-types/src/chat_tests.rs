use super::*;
use serde_json::{Value, json};

fn roundtrip<T>(v: Value)
where
    T: serde::de::DeserializeOwned + serde::Serialize,
{
    let parsed: T = serde_json::from_value(v.clone()).unwrap();
    let back = serde_json::to_value(&parsed).unwrap();
    assert_eq!(v, back);
}

#[test]
fn chat_effort_null_roundtrips() {
    // effort present-null must survive as null on the wire.
    let v = json!({
        "id": "chat_1",
        "adapterId": "claude",
        "projectId": "proj_1",
        "status": "active",
        "createdAt": "t",
        "updatedAt": "t",
        "totalCost": 0.0,
        "totalTokensInput": 0,
        "totalTokensOutput": 0,
        "lastContextTokensInput": 0,
        "effort": null,
        "temporary": false,
        "noProject": false
    });
    roundtrip::<Chat>(v);
}

#[test]
fn chat_parent_chat_id_present_as_null_and_as_value() {
    // A fork's parent is absent (skipped) on an unrelated (non-fork) chat, present
    // as null when explicitly cleared/known-absent, and present as a value on a fork.
    let base = json!({
        "id": "chat_1",
        "adapterId": "claude",
        "projectId": "proj_1",
        "status": "active",
        "createdAt": "t",
        "updatedAt": "t",
        "totalCost": 0.0,
        "totalTokensInput": 0,
        "totalTokensOutput": 0,
        "lastContextTokensInput": 0,
        "temporary": false,
        "noProject": false
    });
    let no_parent: Chat = serde_json::from_value(base.clone()).unwrap();
    assert_eq!(no_parent.parent_chat_id, None);
    assert!(
        !serde_json::to_string(&no_parent)
            .unwrap()
            .contains("parentChatId")
    );

    let mut with_null = base.clone();
    with_null["parentChatId"] = Value::Null;
    roundtrip::<Chat>(with_null);

    let mut with_value = base;
    with_value["parentChatId"] = Value::String("chat_parent".to_string());
    roundtrip::<Chat>(with_value);
}

#[test]
fn message_content_leaf_and_node() {
    // Leaf arm
    roundtrip::<MessageContent>(json!({ "type": "text", "text": "hi" }));
    // Node arm: tool_result with structuredPatch
    roundtrip::<MessageContent>(json!({
        "type": "tool_result",
        "toolUseId": "toolu_01A",
        "content": "4\n",
        "isError": false,
        "structuredPatch": [
            { "oldStart": 1, "oldLines": 1, "newStart": 1, "newLines": 1, "lines": [" 4"] }
        ],
        "originalFile": "a.txt",
        "modifiedFile": "a.txt"
    }));
    // Node arm: tool_use
    roundtrip::<MessageContent>(json!({
        "type": "tool_use",
        "id": "toolu_01A",
        "name": "Bash",
        "input": { "command": "echo 4" }
    }));
    // Node arm: tool_result with images — omitted when empty,
    // present in source order when populated.
    roundtrip::<MessageContent>(json!({
        "type": "tool_result",
        "toolUseId": "toolu_02B",
        "content": "",
        "isError": false,
        "images": [{ "mediaType": "image/png", "data": "AAAA" }]
    }));
    let no_images: MessageContent = serde_json::from_value(json!({
        "type": "tool_result",
        "toolUseId": "toolu_03C",
        "content": "ok",
        "isError": false
    }))
    .unwrap();
    assert!(
        !serde_json::to_string(&no_images)
            .unwrap()
            .contains("images")
    );
}
