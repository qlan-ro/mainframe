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
fn wire_meta_deserializes_as_other_and_equals_the_fidelity_it_came_from() {
    let typed = DiffMeta::Fidelity(diff(Some("x"), Some("y")));
    let back: DiffMeta = serde_json::from_str(&serde_json::to_string(&typed).unwrap()).unwrap();
    assert!(matches!(back, DiffMeta::Other(_)));
    assert_eq!(back, typed);
    assert_ne!(back, DiffMeta::Fidelity(diff(Some("x"), Some("z"))));
}
