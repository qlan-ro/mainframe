#[test]
fn reload_keeps_user_images_with_or_without_text() {
    for text in ["", "look here"] {
        let item = serde_json::from_value(serde_json::json!({
            "type": "userMessage", "id": "steer",
            "content": [
                {"type": "image", "url": "data:image/png;base64,YQ=="},
                {"type": "text", "text": text}
            ]
        }))
        .unwrap();
        let messages = mainframe_adapter_codex::history::convert_thread_items(
            &[item],
            "chat",
            &Default::default(),
            &Default::default(),
        );
        assert_eq!(messages.len(), 1);
        assert_eq!(
            messages[0].content.len(),
            if text.is_empty() { 1 } else { 2 }
        );
        assert!(
            serde_json::to_string(&messages[0])
                .unwrap()
                .contains("YQ==")
        );
    }
}
