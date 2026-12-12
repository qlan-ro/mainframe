use super::*;
use serde_json::json;

macro_rules! fixture {
    ($name:literal) => {{
        let text = include_str!(concat!(
            "../../mainframe-types/tests/fixtures/acp/",
            $name,
            ".json"
        ));
        let mut value: Value = serde_json::from_str(text).unwrap();
        value.as_object_mut().unwrap().remove("_provenance");
        value
    }};
}

#[test]
fn the_wire_shapes_match_their_pinned_fixtures() {
    let capabilities = mainframe_capabilities(DEFAULT_HEARTBEAT_INTERVAL_MS);
    assert_eq!(
        serde_json::to_value(capabilities).unwrap(),
        fixture!("extensions.capabilities")
    );
    let cursor = RevisionCursor {
        epoch: "ep_4b7f9c21".into(),
        revision: 42,
    };
    for (note, expected) in [
        (
            cursor_notification("chat_9f2a3b1c", &cursor),
            fixture!("cursor.notification"),
        ),
        (
            replay_complete_notification("chat_1", false),
            fixture!("replay-complete.notification"),
        ),
        (
            heartbeat_notification(42),
            fixture!("heartbeat.notification"),
        ),
        (
            gate_resolved_notification("chat_1", "gate-req_1"),
            fixture!("gate-resolved.notification"),
        ),
    ] {
        assert_eq!(serde_json::to_value(&note).unwrap(), expected);
    }
    assert_eq!(
        replay_complete_notification("chat_1", true).params,
        Some(fixture!("replay-complete.params-aborted"))
    );
}

#[test]
fn a_client_opts_in_under_the_mainframe_meta_namespace() {
    let asking = json!({"_meta": {"_mainframe.dev": {"revisionCursors": true}}});
    let silent = json!({"_meta": {"_mainframe.dev": {}}});
    for (params, opted_in) in [(Some(&asking), true), (Some(&silent), false), (None, false)] {
        assert_eq!(
            client_opts_into_revision_cursors(params),
            opted_in,
            "{params:?}"
        );
    }
}

/// Only a reason that names this very attempt says how many there are.
#[test]
fn retry_status_takes_its_maximum_from_a_reason_naming_this_attempt() {
    for (attempt, reason, maximum) in [
        (2, Some("Reconnecting... 2/5"), Some(5)),
        (3, Some("Reconnecting... 2/5"), None),
        (1, Some("overloaded_error"), None),
        (0, Some("Reconnecting... waiting for network"), None),
        (4, None, None),
    ] {
        let note = retry_status_notification("chat_1", attempt, reason);
        assert_eq!(note.method, "_mainframe.dev/retry_status");
        let mut expected = json!({"sessionId": "chat_1", "attempt": attempt});
        if let Some(maximum) = maximum {
            expected["maxAttempts"] = json!(maximum);
        }
        if let Some(reason) = reason {
            expected["reason"] = json!(reason);
        }
        assert_eq!(note.params, Some(expected), "{attempt} {reason:?}");
    }
}
