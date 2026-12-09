//! The field-schema/idempotent projection of the action catalog: an empty
//! `fields` list on the wire is exactly the bug that made `run_action` render a
//! blank form, so these are the regression net for that gap, split out of
//! `registry_tests.rs` to stay under the file line cap.

use super::ActionRegistry;

/// Every registered action's field-schema keys must be a subset of its own
/// JSON-Schema `properties` keys, or the editor would render a control that
/// patches a param the action's `parse_input` never reads.
#[test]
fn field_schema_keys_are_a_subset_of_the_json_schema_properties() {
    let mut registry = ActionRegistry::new();
    super::register_all_actions(&mut registry).unwrap();

    for manifest in registry.catalog() {
        let properties = manifest.params_schema["properties"]
            .as_object()
            .unwrap_or_else(|| panic!("{}: params_schema has no 'properties' object", manifest.id));
        for field in &manifest.fields {
            assert!(
                properties.contains_key(&field.key),
                "{}: field '{}' has no matching params_schema property",
                manifest.id,
                field.key
            );
        }
    }
}
