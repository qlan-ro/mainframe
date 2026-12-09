use super::*;
use serde_json::json;

fn image(media_type: &str, path: Option<&str>) -> ImageInput {
    ImageInput {
        media_type: media_type.to_string(),
        data: "AAA".to_string(),
        path: path.map(str::to_string),
    }
}

#[test]
fn multiple_images_keep_input_order() {
    let out = build_turn_input(
        "hi",
        &[
            image("image/png", Some("/tmp/a.png")),
            image("image/jpeg", Some("/tmp/b.jpg")),
        ],
    );
    assert_eq!(
        serde_json::to_value(out.input).unwrap(),
        json!([
            { "type": "localImage", "path": "/tmp/a.png" },
            { "type": "localImage", "path": "/tmp/b.jpg" },
            { "type": "text", "text": "hi", "text_elements": [] }
        ])
    );
}

#[test]
fn unsupported_media_type_is_undeliverable_even_with_a_path() {
    let out = build_turn_input("hi", &[image("image/heic", Some("/tmp/a.heic"))]);
    assert_eq!(
        out.undeliverable,
        vec![UndeliverableReason::UnsupportedFormat]
    );
}

#[test]
fn accepted_media_types_are_png_jpeg_gif_webp() {
    for media_type in [
        "image/png",
        "image/jpeg",
        "image/gif",
        "image/webp",
        "IMAGE/PNG",
        "image/png; charset=binary",
    ] {
        let out = build_turn_input("hi", &[image(media_type, Some("/tmp/a.img"))]);
        assert!(
            out.undeliverable.is_empty(),
            "expected {media_type} to deliver"
        );
    }
}

#[test]
fn empty_message_still_carries_a_text_entry() {
    let out = build_turn_input("", &[]);
    assert_eq!(
        serde_json::to_value(out.input).unwrap(),
        json!([{ "type": "text", "text": "", "text_elements": [] }])
    );
}

#[test]
fn notice_plural_same_reason() {
    assert_eq!(
        undeliverable_notice(&[
            UndeliverableReason::UnsupportedFormat,
            UndeliverableReason::UnsupportedFormat
        ]),
        Some(
            "2 images couldn't be attached (unsupported format) — the rest of your message was sent."
                .to_string()
        )
    );
}

#[test]
fn notice_mixed_reasons() {
    assert_eq!(
        undeliverable_notice(&[
            UndeliverableReason::UnsupportedFormat,
            UndeliverableReason::UnsupportedFormat,
            UndeliverableReason::MissingFile,
        ]),
        Some(
            "3 images couldn't be attached (2 unsupported format, 1 missing file) — the rest of your message was sent."
                .to_string()
        )
    );
}
