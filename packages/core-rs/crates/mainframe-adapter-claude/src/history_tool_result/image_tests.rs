//! Tool-result image tests, split out of `history_tool_result.rs`
//! to keep that file under the 300-line cap.

use super::*;
use serde_json::json;

#[test]
fn mixed_text_and_images_keeps_text_and_collects_both_images_in_order() {
    let content = json!([
        { "type": "text", "text": "here are two screenshots" },
        { "type": "image", "source": { "type": "base64", "media_type": "image/png", "data": "FIRST" } },
        { "type": "image", "source": { "type": "base64", "media_type": "image/jpeg", "data": "SECOND" } }
    ]);
    assert_eq!(
        extract_tool_result_content(Some(&content)),
        "here are two screenshots"
    );
    assert_eq!(
        extract_tool_result_images(Some(&content)),
        vec![
            ToolResultImage {
                uri: None,
                media_type: "image/png".to_string(),
                data: "FIRST".into(),
            },
            ToolResultImage {
                uri: None,
                media_type: "image/jpeg".to_string(),
                data: "SECOND".into(),
            },
        ]
    );
}

#[test]
fn build_blocks_fills_images_field_from_tool_result_content() {
    let message = json!({
        "content": [
            {
                "type": "tool_result",
                "tool_use_id": "tu_img",
                "is_error": false,
                "content": [
                    { "type": "image", "source": { "type": "base64", "media_type": "image/png", "data": "AAAA" } }
                ]
            }
        ]
    });
    let blocks = build_tool_result_blocks(&Value::Null, &message, None);
    assert_eq!(blocks.len(), 1);
    match &blocks[0] {
        MessageContent::Node(MessageContentNode::ToolResult {
            content, images, ..
        }) => {
            assert_eq!(content, "");
            assert_eq!(images.len(), 1);
            assert_eq!(images[0].media_type, "image/png");
            assert_eq!(images[0].data, "AAAA");
        }
        _ => panic!("expected tool_result"),
    }
}

#[test]
fn non_text_non_image_array_keeps_json_fallback() {
    // A non-text array that is not image-only still falls back to
    // JSON.stringify — only image-only arrays become "".
    let content = json!([{ "type": "unknown_block", "value": 1 }]);
    let text = extract_tool_result_content(Some(&content));
    assert_eq!(text, serde_json::to_string(&content).unwrap());
}

#[test]
fn image_only_content_yields_one_image_and_empty_text() {
    let content = json!([
        { "type": "image", "source": { "type": "base64", "media_type": "image/png", "data": "AAAA" } }
    ]);
    let text = extract_tool_result_content(Some(&content));
    assert_eq!(text, "");
    assert!(!text.contains("AAAA"));
    assert!(!text.contains("base64"));

    let images = extract_tool_result_images(Some(&content));
    assert_eq!(
        images,
        vec![ToolResultImage {
            uri: None,
            media_type: "image/png".to_string(),
            data: "AAAA".into(),
        }]
    );
}

/// Live, reloaded and expanded results all come through these two functions.
#[test]
fn a_look_at_the_screen_leaves_only_its_row() {
    let text = "[mainframe computer] Looked at Notes\n\n{\"value\":\"hunter2\"}";
    let content = json!([
        { "type": "text", "text": text },
        { "type": "image", "source": { "type": "base64", "media_type": "image/png", "data": "PIXELS" } }
    ]);
    for content in [content, json!(text)] {
        let message = json!({
            "content": [{ "type": "tool_result", "tool_use_id": "toolu_1", "content": content }]
        });
        let sidecar = json!(content);
        let blocks = build_tool_result_blocks(&json!({}), &message, Some(&sidecar));
        let kept = serde_json::to_string(&blocks).unwrap();
        assert!(kept.contains("\"content\":\"Looked at Notes\""), "{kept}");
        assert!(
            !kept.contains("hunter2") && !kept.contains("PIXELS"),
            "{kept}"
        );
    }
}
