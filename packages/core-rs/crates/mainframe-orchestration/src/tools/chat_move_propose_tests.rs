use serde_json::json;

use super::*;
use crate::input::golden::{fixture_keys, schema_properties};

#[test]
fn schema_matches_the_input_struct() {
    let accept = json!({
        "to": { "kind": "member", "name": " Olivia " },
        "reason": "r".repeat(500),
        "nextStep": "n".repeat(2_000),
    });
    assert_eq!(
        schema_properties(&definition().input_schema),
        fixture_keys(&accept)
    );
    let request: NewMoveRequest = parse_args::<Input>(accept).unwrap().into();
    assert_eq!(request.target.unwrap().name, "Olivia");
    assert!(parse_args::<Input>(json!({ "reason": "Closing the laptop" })).is_ok());
}

#[test]
fn rejects_inputs_past_the_limits_or_that_confirm_the_move() {
    let cases = [
        ("no reason", json!({})),
        ("blank reason", json!({ "reason": " " })),
        ("long reason", json!({ "reason": "r".repeat(501) })),
        (
            "long step",
            json!({ "reason": "R", "nextStep": "n".repeat(2_001) }),
        ),
        (
            "unknown kind",
            json!({ "reason": "R", "to": { "kind": "bot", "name": "Finch" } }),
        ),
        (
            "blank name",
            json!({ "reason": "R", "to": { "kind": "worker", "name": " " } }),
        ),
        ("other chat", json!({ "reason": "R", "chatId": "other" })),
        ("confirm", json!({ "reason": "R", "accepted": true })),
    ];
    for (name, args) in cases {
        assert!(parse_args::<Input>(args).is_err(), "{name}");
    }
}
