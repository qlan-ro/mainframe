//! The empty-part cases shared with the TypeScript copy.

use serde_json::{Value, json};

use crate::actions::known_manifest;

use super::AutomationDefinition;
use super::missing_parts::missing_parts;

fn fixture() -> Value {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../types/fixtures/automations/missing-parts.json");
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

fn definition(value: &Value) -> AutomationDefinition {
    serde_json::from_value(value.clone()).unwrap()
}

#[test]
fn every_shared_case_reports_the_same_missing_parts() {
    let fixture = fixture();
    for case in fixture["cases"].as_array().unwrap() {
        let saved = case.get("saved").map(definition);
        let found = missing_parts(&definition(&case["definition"]), saved.as_ref());
        let mut found = serde_json::to_value(found).unwrap();
        for issue in found.as_array_mut().unwrap() {
            let issue = issue.as_object_mut().unwrap();
            if issue["stepId"].is_null() {
                issue.remove("stepId");
            }
        }
        assert_eq!(found, case["issues"], "{}", case["name"]);
    }
}

/// The TypeScript side checks against these entries, so they must be the real ones.
#[test]
fn the_shared_action_entries_match_the_catalog() {
    for action in fixture()["actions"].as_array().unwrap() {
        let manifest = known_manifest(action["id"].as_str().unwrap()).unwrap();
        assert_eq!(json!(manifest.fields), action["fields"], "{}", action["id"]);
        let required = &manifest.params_schema["required"];
        assert_eq!(*required, action["required"], "{}", action["id"]);
    }
}
