//! Cold reload keeps user image prompts, with or without text.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

#[test]
fn reload_keeps_user_images_with_or_without_text() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("image.png");
    std::fs::write(&path, b"a").unwrap();
    for image in [
        serde_json::json!({"type": "image", "url": "data:image/png;base64,YQ=="}),
        serde_json::json!({"type": "localImage", "path": path}),
    ] {
        for text in ["", "look here"] {
            assert_image_survives_reload(&image, text, "YQ==");
        }
    }
}

#[test]
fn reload_keeps_an_extensionless_png() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("screenshot");
    std::fs::write(&path, b"\x89PNG\r\n\x1a\n").unwrap();
    let image = serde_json::json!({"type": "localImage", "path": path});
    for text in ["", "look here"] {
        assert_image_survives_reload(&image, text, "iVBORw0KGgo=");
    }
}

#[test]
fn reload_keeps_an_image_only_prompt_when_the_image_type_is_unknown() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("image.unknown");
    std::fs::write(&path, b"unknown").unwrap();
    let image = serde_json::json!({"type": "localImage", "path": path});
    let messages = reload_image_prompt(&image, "");
    assert_eq!(messages.len(), 1);
    assert_eq!(messages[0].content.len(), 1);
    assert_eq!(
        serde_json::to_value(&messages[0].content[0]).unwrap()["text"].as_str(),
        Some("[Image unavailable]")
    );
}

fn reload_image_prompt(
    image: &serde_json::Value,
    text: &str,
) -> Vec<mainframe_types::chat::ChatMessage> {
    let item = serde_json::from_value(serde_json::json!({
        "type": "userMessage", "id": "steer",
        "content": [
            image,
            {"type": "text", "text": text}
        ]
    }))
    .unwrap();
    mainframe_adapter_codex::history::convert_thread_items(
        &[item],
        "chat",
        &std::collections::HashMap::new(),
        &Default::default(),
    )
}

fn assert_image_survives_reload(image: &serde_json::Value, text: &str, data: &str) {
    let messages = reload_image_prompt(image, text);
    assert_eq!(messages.len(), 1);
    assert_eq!(
        messages[0].content.len(),
        if text.is_empty() { 1 } else { 2 }
    );
    let image = serde_json::to_value(&messages[0].content[0]).unwrap();
    assert_eq!(image["mediaType"], "image/png");
    assert_eq!(image["data"], data);
}
