//! The definition wire format shared with the TypeScript types: the canonical fixtures, the shapes
//! they leave out, and what a save refuses.

use std::path::Path;

use serde_json::{Value, json};

use super::{AutomationCreateInput, AutomationDefinition, validate};

#[test]
fn canonical_fixtures_round_trip_losslessly_and_validate_clean() {
    let fixtures =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../types/fixtures/automations");
    for name in [
        "daily-health-log",
        "daily-standup",
        "pr-auto-review",
        "morning-pr-sweep",
        "ship-work",
        "daily-feature-spike",
        "release-digest",
    ] {
        let raw = std::fs::read_to_string(fixtures.join(format!("{name}.json"))).unwrap();
        let parsed: AutomationCreateInput =
            serde_json::from_str(&raw).unwrap_or_else(|error| panic!("{name}: {error}"));
        let raw: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(serde_json::to_value(&parsed).unwrap(), raw, "{name}");
        assert_eq!(validate(&parsed.definition), vec![], "{name}");
    }
}

#[test]
fn an_automation_saved_with_attachments_loads_without_them() {
    let step =
        json!({"id": "a", "kind": "ask_agent", "prompt": ["go"], "attachments": ["design.png"]});
    let step: super::step::Step = serde_json::from_value(step).unwrap();
    let saved = serde_json::to_value(step).unwrap();
    assert_eq!(
        saved,
        json!({"id": "a", "kind": "ask_agent", "prompt": ["go"]})
    );
}

#[test]
fn shapes_the_fixtures_leave_out_round_trip() {
    let token = json!({"stepId": "s", "output": "o"});
    let mut steps = vec![
        json!({
            "id": "a", "kind": "ask_agent", "prompt": ["go"], "adapterId": "claude", "model": "opus",
            "permissionMode": "acceptEdits", "projectId": "proj-1",
            "outputName": "agent_result_2"
        }),
        json!({"id": "f", "kind": "ask_me", "title": "Pick", "fields": [], "outputName": "mood_2"}),
        json!({
            "id": "r", "kind": "run_action", "actionId": "notion.add_row", "credential": "notion-main",
            "params": {}, "outputAs": "lines", "outputName": "page_url_2"
        }),
    ];
    for condition in [
        json!({"token": token, "comparator": "is_not", "value": "x"}),
        json!({"token": token, "comparator": "contains", "value": "x"}),
        json!({"token": token, "comparator": "starts_with", "value": "x"}),
        json!({"token": token, "comparator": "eq", "value": 5}),
        json!({"token": token, "comparator": "lt", "value": 5}),
        json!({"token": token, "comparator": "gt", "value": 5}),
        json!({"token": token, "comparator": "is_empty"}),
        json!({"token": token, "comparator": "not_empty"}),
    ] {
        steps.push(json!({
            "id": "i", "kind": "if", "match": "all", "conditions": [condition], "then": [], "otherwise": []
        }));
    }
    let schedule = |pattern: Value| json!({"id": "t", "kind": "schedule", "schedule": pattern, "onMissed": "run_once"});
    // A null `lastDeliveryAt` means "registered, never delivered", so it must not be dropped.
    let registration = json!({"hookId": "h", "url": "http://127.0.0.1/h", "lastDeliveryAt": null});
    let triggers = [
        schedule(json!({"type": "weekly", "days": [1, 3, 5], "at": "09:30"})),
        schedule(json!({"type": "every_n_hours", "n": 6})),
        json!({"id": "t", "kind": "event", "event": "session.finished"}),
        json!({"id": "t", "kind": "event", "event": "automation.finished", "automationId": "a-1"}),
        json!({"id": "t", "kind": "event", "event": "automation.failed", "automationId": "a-1"}),
        json!({"id": "t", "kind": "webhook", "hookId": "h", "preset": "github_pr_opened"}),
        json!({"id": "t", "kind": "webhook", "hookId": "h", "registration": registration}),
    ];

    let steps = steps
        .into_iter()
        .map(|step| json!({"triggers": [], "steps": [step]}));
    let triggers = triggers
        .into_iter()
        .map(|trigger| json!({"triggers": [trigger], "steps": []}));
    for raw in steps.chain(triggers) {
        let parsed: AutomationDefinition =
            serde_json::from_value(raw.clone()).unwrap_or_else(|error| panic!("{raw}: {error}"));
        assert_eq!(serde_json::to_value(&parsed).unwrap(), raw);
    }
}

#[test]
fn unknown_fields_and_names_are_refused() {
    let cases = json!([
        [{"triggers": [], "steps": [], "name": "smuggled"}, "unknown field `name`"],
        [{"triggers": [], "steps": [
            {"id": "n", "kind": "notify", "message": [], "bogus": 1}
        ]}, "unknown field `bogus`"],
        [{"triggers": [], "steps": [
            {"id": "n", "kind": "does_not_exist", "message": []}
        ]}, "unknown variant `does_not_exist`"],
        [{"triggers": [], "steps": [
            {"id": "n", "kind": "notify", "message": [{"text": "tagged form"}]}
        ]}, "untagged enum ChipPart"],
        [{"triggers": [], "steps": [
            {"id": "n", "kind": "notify", "message": [{"token": {"stepId": "a", "output": "r"}, "x": 1}]}
        ]}, "untagged enum ChipPart"],
        [{"triggers": [], "steps": [
            {"id": "r", "kind": "repeat", "items": {"stepId": "a", "output": "r", "kind": "step"}, "steps": []}
        ]}, "unknown field `kind`"],
        [{"triggers": [], "steps": [
            {"id": "l", "kind": "if", "match": "all", "then": [], "otherwise": [], "conditions": [
                {"token": {"stepId": "a", "output": "r"}, "comparator": "equals", "value": "x"}
            ]}
        ]}, "unknown variant `equals`"],
        [{"steps": [], "triggers": [
            {"id": "t", "kind": "schedule", "schedule": {"type": "once", "at": "x", "n": 2}, "onMissed": "skip"}
        ]}, "unknown field `n`"],
        // A webhook secret must never sit in the definition.
        [{"steps": [], "triggers": [
            {"id": "t", "kind": "webhook", "hookId": "h", "secret": "nope"}
        ]}, "unknown field `secret`"],
    ]);
    for case in cases.as_array().unwrap() {
        let error = serde_json::from_value::<AutomationDefinition>(case[0].clone()).unwrap_err();
        assert!(
            error.to_string().contains(case[1].as_str().unwrap()),
            "{case}: {error}"
        );
    }
}
