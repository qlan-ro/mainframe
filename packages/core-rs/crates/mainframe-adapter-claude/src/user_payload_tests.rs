#[test]
fn a_steer_payload_asks_for_the_next_boundary_never_now() {
    let images = [image_with_path("image/png", "AAA", "/tmp/a.png")];
    let payload =
        super::build_steer_payload("chat-1", "also run the tests", &images, Some("u1"), false);
    assert_eq!(payload["message"]["content"][0]["source"]["data"], "AAA");
    assert_eq!(payload["priority"], "next");
    assert_eq!(payload["uuid"], "u1");
    assert_eq!(
        payload["message"]["content"][1]["text"],
        "also run the tests"
    );
}

use mainframe_adapter_api::ImageInput;

fn image_with_path(media_type: &str, data: &str, path: &str) -> ImageInput {
    ImageInput {
        media_type: media_type.to_string(),
        data: data.to_string(),
        path: Some(path.to_string()),
    }
}

#[test]
fn image_block_precedes_the_text_block() {
    let images = vec![image_with_path("image/png", "AAA", "/tmp/a.png")];
    let payload = super::build_user_payload("chat-1", "hi", &images, None);

    assert_eq!(
        payload["message"]["content"],
        serde_json::json!([
            {
                "type": "image",
                "source": { "type": "base64", "media_type": "image/png", "data": "AAA" },
            },
            { "type": "text", "text": "hi" },
        ])
    );
}

#[test]
fn empty_message_with_an_image_emits_no_text_block() {
    let images = vec![image_with_path("image/png", "AAA", "/tmp/a.png")];
    let payload = super::build_user_payload("chat-1", "", &images, None);

    assert_eq!(
        payload["message"]["content"],
        serde_json::json!([
            {
                "type": "image",
                "source": { "type": "base64", "media_type": "image/png", "data": "AAA" },
            },
        ])
    );
}

#[test]
fn empty_message_without_images_still_emits_one_empty_text_block() {
    let payload = super::build_user_payload("chat-1", "", &[], None);

    assert_eq!(
        payload["message"]["content"],
        serde_json::json!([{ "type": "text", "text": "" }])
    );
}

#[test]
fn uuid_is_attached_when_present_and_absent_otherwise() {
    let with_uuid = super::build_user_payload("chat-1", "hi", &[], Some("uuid-1"));
    assert_eq!(with_uuid["uuid"], serde_json::json!("uuid-1"));

    let without_uuid = super::build_user_payload("chat-1", "hi", &[], None);
    assert!(without_uuid.get("uuid").is_none());
}

#[test]
fn envelope_keeps_type_session_id_and_null_parent_tool_use_id() {
    let payload = super::build_user_payload("chat-1", "hi", &[], None);

    assert_eq!(payload["type"], serde_json::json!("user"));
    assert_eq!(payload["session_id"], serde_json::json!("chat-1"));
    assert_eq!(payload["message"]["role"], serde_json::json!("user"));
    assert_eq!(payload["parent_tool_use_id"], serde_json::json!(null));
}

#[test]
fn a_task_result_steer_is_marked_synthetic() {
    let result = r#"<mainframe-task-result task="orchard" chat="child" status="completed">Done.</mainframe-task-result>"#;
    let payload = super::build_steer_payload("chat-1", result, &[], Some("u1"), true);
    assert_eq!(payload["isSynthetic"], true);
    let typed = super::build_steer_payload("chat-1", result, &[], Some("u2"), false);
    assert!(typed.get("isSynthetic").is_none());
}
