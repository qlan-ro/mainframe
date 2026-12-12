use super::*;
use serde_json::json;

#[test]
fn per_container_variant_patches_only_the_matching_id_leaving_siblings_untouched() {
    let mut container: DisplayMessage = serde_json::from_value(json!({
        "id":"container","chatId":"c","type":"assistant","timestamp":"2026-10-02T00:00:00Z",
        "content":[
            {"type":"tool_call","id":"a","name":"Bash","input":{},"category":"default",
                "timing":{"startedAt":1000,"completedAt":1300}},
            {"type":"tool_call","id":"b","name":"Bash","input":{},"category":"default"}
        ]
    }))
    .unwrap();

    apply_tool_call_timing_to_container(
        &mut container,
        "b",
        Some(serde_json::from_value(json!({"startedAt":1100})).unwrap()),
    );

    let out = serde_json::to_value(&container).unwrap();
    assert_eq!(
        out["content"][0]["timing"],
        json!({"startedAt":1000,"completedAt":1300}),
        "sibling id 'a' must keep its own timing"
    );
    assert_eq!(out["content"][1]["timing"], json!({"startedAt":1100}));

    apply_tool_call_timing_to_container(&mut container, "a", None);
    let out = serde_json::to_value(&container).unwrap();
    assert!(
        out["content"][0].get("timing").is_none(),
        "None must clear the matching id's timing"
    );
}
