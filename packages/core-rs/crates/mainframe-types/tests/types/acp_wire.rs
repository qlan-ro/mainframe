//! ACP edge shapes the vendored fixtures do not cover.

use serde_json::json;

use super::round_trip;
use mainframe_types::acp::content::ContentBlock;
use mainframe_types::acp::extensions::{ItemMeta, MainframeCapabilities};
use mainframe_types::acp::tool_call::ToolCallContent;

#[test]
fn content_and_tool_call_edges_round_trip() {
    round_trip::<ContentBlock>(
        "image with uri and meta",
        json!({"type": "image", "data": "aGk=", "mimeType": "image/jpeg", "uri": "file:///s.jpg",
            "_meta": { "_mainframe.dev": { "source": "capture" } }}),
    );
    round_trip::<ToolCallContent>(
        "diff move",
        json!({"type": "diff", "changes": [{ "operation": "move", "oldPath": "/w/old.ts", "path": "/w/new.ts" }]}),
    );
    let null_patch = json!({"type": "diff", "changes": [{ "operation": "add", "path": "/w/n.ts" }], "patch": null});
    let ToolCallContent::Diff(diff) = serde_json::from_value(null_patch).unwrap() else {
        panic!("expected diff variant");
    };
    assert_eq!(diff.patch, None);
}

#[test]
fn capabilities_omit_absent_flags_and_keep_explicit_false() {
    let absent = round_trip::<MainframeCapabilities>("all absent", json!({}));
    assert_eq!(absent.authoritative_item_streaming, None);
    for value in [true, false] {
        let caps = round_trip::<MainframeCapabilities>(
            &value.to_string(),
            json!({ "authoritativeItemStreaming": value }),
        );
        assert_eq!(caps.authoritative_item_streaming, Some(value));
    }
}

#[test]
fn item_meta_drops_malformed_optional_parts_but_keeps_the_rest() {
    let meta: ItemMeta = serde_json::from_value(json!({
        "containerId": "container", "parentToolCallId": "parent", "messageMeta": {"custom": "kept"},
        "toolCallTiming": {"startedAt": 1000, "completedAt": 999}
    }))
    .unwrap();
    assert_eq!(
        serde_json::to_value(meta).unwrap(),
        json!({"containerId": "container", "parentToolCallId": "parent", "messageMeta": {"custom": "kept"}})
    );
    for sources in [
        json!({"version": 9}),
        json!({"version": 1, "sources": [{}]}),
    ] {
        let meta: ItemMeta = serde_json::from_value(
            json!({"containerId": "legacy", "streaming": true, "presentationSources": sources}),
        )
        .unwrap();
        assert_eq!(meta.streaming, Some(true), "{sources}");
        assert_eq!(meta.container_id.as_deref(), Some("legacy"), "{sources}");
        assert!(meta.presentation_sources.is_none(), "{sources}");
    }
}
