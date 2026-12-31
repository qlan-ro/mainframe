use serde_json::json;

use super::*;
use crate::input::golden::{fixture_keys, schema_properties};

#[test]
fn schema_matches_the_input_struct() {
    let every_field = json!({
        "action": "create", "automationId": "a", "projectId": "p", "name": "Check",
        "prompt": "Look.", "schedule": { "type": "daily", "at": "09:00" },
    });
    assert_eq!(
        schema_properties(&propose_definition().input_schema),
        fixture_keys(&every_field)
    );
    assert!(serde_json::from_value::<ProposeInput>(every_field).is_ok());
}

#[test]
fn a_proposal_carries_exactly_what_its_action_needs() {
    let daily = json!({ "type": "daily", "at": "09:00" });
    let create =
        json!({ "action": "create", "name": "Check", "prompt": "Look.", "schedule": daily });
    let but = |key: &str, value: Value| {
        let mut args = create.clone();
        args[key] = value;
        args
    };
    let cases = [
        ("create", create.clone(), true),
        ("create in a project", but("projectId", json!("p")), true),
        (
            "create an existing one",
            but("automationId", json!("a")),
            false,
        ),
        ("blank name", but("name", json!(" ")), false),
        ("long name", but("name", json!("n".repeat(81))), false),
        ("no prompt", but("prompt", Value::Null), false),
        ("no schedule", but("schedule", Value::Null), false),
        ("confirms itself", but("accepted", json!(true)), false),
        (
            "rename",
            json!({ "action": "change", "automationId": "a", "name": "B" }),
            true,
        ),
        (
            "change nothing",
            json!({ "action": "change", "automationId": "a" }),
            false,
        ),
        (
            "move",
            json!({ "action": "change", "automationId": "a", "name": "B", "projectId": "p" }),
            false,
        ),
        (
            "turn off",
            json!({ "action": "turn_off", "automationId": "a" }),
            true,
        ),
        ("turn off nothing", json!({ "action": "turn_off" }), false),
        (
            "delete with a name",
            json!({ "action": "delete", "automationId": "a", "name": "B" }),
            false,
        ),
        (
            "pause",
            json!({ "action": "pause", "automationId": "a" }),
            false,
        ),
    ];
    for (name, args, accepted) in cases {
        assert_eq!(parse_args::<ProposeInput>(args).is_ok(), accepted, "{name}");
    }
}
