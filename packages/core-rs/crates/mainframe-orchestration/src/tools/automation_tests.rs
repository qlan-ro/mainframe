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

fn accepts(args: &Value) -> bool {
    parse_args::<ProposeInput>(args.clone()).is_ok()
}

#[test]
fn create_needs_a_name_a_question_and_a_schedule() {
    let create = json!({
        "action": "create", "name": "Check", "prompt": "p".repeat(4_000),
        "schedule": { "type": "daily", "at": "09:00" },
    });
    assert!(accepts(&create));
    for (name, key, value, accepted) in [
        ("in a project", "projectId", json!("p"), true),
        ("an existing one", "automationId", json!("a"), false),
        ("blank name", "name", json!(" "), false),
        ("long name", "name", json!("n".repeat(81)), false),
        ("no prompt", "prompt", Value::Null, false),
        (
            "too long for its card",
            "prompt",
            json!("p".repeat(4_001)),
            false,
        ),
        ("no schedule", "schedule", Value::Null, false),
        ("confirms itself", "accepted", json!(true), false),
    ] {
        let mut args = create.clone();
        args[key] = value;
        assert_eq!(accepts(&args), accepted, "{name}");
    }
}

#[test]
fn every_other_action_names_an_automation_and_only_a_change_edits_it() {
    for (name, args, accepted) in [
        ("rename", json!({ "action": "change", "name": "B" }), true),
        ("change nothing", json!({ "action": "change" }), false),
        (
            "move",
            json!({ "action": "change", "name": "B", "projectId": "p" }),
            false,
        ),
        ("turn off", json!({ "action": "turn_off" }), true),
        (
            "delete with a name",
            json!({ "action": "delete", "name": "B" }),
            false,
        ),
        ("pause", json!({ "action": "pause" }), false),
    ] {
        let mut named = args.clone();
        named["automationId"] = json!("a");
        assert_eq!(accepts(&named), accepted, "{name}");
        assert!(!accepts(&args), "{name}, without an id");
    }
}
