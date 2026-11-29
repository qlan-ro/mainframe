use serde_json::json;

use super::DiffMeta;
use crate::acp::extensions::{MAINFRAME_META_NAMESPACE, StructuredDiff};
use crate::chat::DiffHunk;

fn diff(original: Option<&str>, modified: Option<&str>) -> StructuredDiff {
    StructuredDiff {
        structured_patch: vec![
            DiffHunk {
                old_start: 3,
                old_lines: 2,
                new_start: 3,
                new_lines: 1,
                lines: vec![" keep".into(), "-gone \"quoted\"".into(), "+añadido".into()],
            },
            DiffHunk {
                old_start: 40,
                old_lines: 0,
                new_start: 39,
                new_lines: 1,
                lines: vec!["+tail\n".into()],
            },
        ]
        .into(),
        original_file: original.map(Into::into),
        modified_file: modified.map(Into::into),
    }
}

/// `Fidelity` writes exactly the bytes the `Value` it replaces wrote.
#[test]
fn fidelity_serializes_byte_for_byte_like_the_value_form() {
    for diff in [
        diff(Some("a\n\tb \u{1F600}\n"), Some("a\nc\n")),
        diff(None, Some("created\n")),
        diff(Some("before"), None),
        diff(None, None),
    ] {
        let value = json!({ MAINFRAME_META_NAMESPACE: diff });
        let typed = DiffMeta::Fidelity(diff);
        assert_eq!(
            serde_json::to_string(&typed).unwrap(),
            serde_json::to_string(&value).unwrap()
        );
        assert_eq!(typed.to_value(), value);
    }
}

#[test]
fn known_meta_deserializes_as_fidelity() {
    let typed = DiffMeta::Fidelity(diff(Some("x"), Some("y")));
    let back: DiffMeta = serde_json::from_str(&serde_json::to_string(&typed).unwrap()).unwrap();
    assert!(matches!(back, DiffMeta::Fidelity(_)));
    assert_eq!(back, typed);
    assert_ne!(back, DiffMeta::Fidelity(diff(Some("x"), Some("z"))));
}

#[test]
fn unfamiliar_meta_round_trips_without_losing_fields() {
    let known = json!({ MAINFRAME_META_NAMESPACE: diff(Some("before"), Some("after")) });
    let mut sibling = known.clone();
    sibling["other"] = json!(true);
    let mut extra_field = known.clone();
    extra_field[MAINFRAME_META_NAMESPACE]["future"] = json!(true);
    let mut extra_hunk_field = known.clone();
    extra_hunk_field[MAINFRAME_META_NAMESPACE]["structuredPatch"][0]["future"] = json!(true);
    let mut null_text = known;
    null_text[MAINFRAME_META_NAMESPACE]["originalFile"] = json!(null);

    for value in [
        sibling,
        extra_field,
        extra_hunk_field,
        null_text,
        json!([1]),
    ] {
        let decoded = serde_json::from_value::<DiffMeta>(value.clone()).unwrap();
        assert!(matches!(decoded, DiffMeta::Other(_)));
        assert_eq!(serde_json::to_value(decoded).unwrap(), value);
    }
}
