use super::*;
use serde_json::{Value, json};

fn roundtrip<T>(v: Value)
where
    T: serde::de::DeserializeOwned + serde::Serialize,
{
    let parsed: T = serde_json::from_value(v.clone()).unwrap();
    let back = serde_json::to_value(&parsed).unwrap();
    assert_eq!(v, back);
}

#[test]
fn control_request_full_tagged_suggestion() {
    let v = json!({
        "requestId": "req_001",
        "toolName": "Bash",
        "toolUseId": "toolu_01A",
        "input": { "command": "rm -rf /tmp/scratch" },
        "suggestions": [
            {
                "type": "addRules",
                "rules": [ { "toolName": "Bash", "ruleContent": "rm -rf /tmp/*" } ],
                "behavior": "allow",
                "destination": "session"
            }
        ],
        "decisionReason": "Destructive command outside project root"
    });
    roundtrip::<ControlRequest>(v);
}

#[test]
fn control_request_minimal_omits_reason() {
    let v = json!({
        "requestId": "req_001",
        "toolName": "Bash",
        "toolUseId": "toolu_01A",
        "input": { "command": "ls" },
        "suggestions": []
    });
    roundtrip::<ControlRequest>(v.clone());
    let s = serde_json::to_string(&serde_json::from_value::<ControlRequest>(v).unwrap()).unwrap();
    assert!(!s.contains("decisionReason"));
}

#[test]
fn control_update_set_mode_variant() {
    let v = json!({ "type": "setMode", "mode": "plan", "destination": "session" });
    roundtrip::<ControlUpdate>(v);
}

#[test]
fn adapter_info_fork_unavailable_reason_roundtrips_and_omits_when_absent() {
    let v = json!({
        "id": "codex",
        "name": "Codex",
        "description": "Codex adapter",
        "installed": true,
        "models": [],
        "capabilities": { "planMode": false, "autoMode": false, "noPersistence": false, "fork": false },
        "forkUnavailableReason": "Forking Codex chats needs Codex CLI 0.143.0 or newer (installed: 0.140.0)"
    });
    roundtrip::<AdapterInfo>(v);

    let no_reason: AdapterInfo = serde_json::from_value(json!({
        "id": "claude",
        "name": "Claude",
        "description": "Claude adapter",
        "installed": true,
        "models": [],
        "capabilities": { "planMode": false, "autoMode": false, "fork": true }
    }))
    .unwrap();
    assert_eq!(no_reason.fork_unavailable_reason, None);
    let s = serde_json::to_string(&no_reason).unwrap();
    assert!(!s.contains("forkUnavailableReason"));
}

/// `lastTurnId` round-trips camelCase, is omitted when absent,
/// and an older payload with no such key still deserializes (`serde(default)`).
#[test]
fn fork_source_last_turn_id_roundtrips_and_is_optional() {
    roundtrip::<ForkSource>(json!({
        "sourceSessionId": "sess_1",
        "lastTurnId": "turn_9"
    }));
    let older_payload: ForkSource =
        serde_json::from_value(json!({ "sourceSessionId": "sess_1" })).unwrap();
    assert_eq!(older_payload.last_turn_id, None);

    let s = serde_json::to_string(&ForkSource {
        source_session_id: "sess_1".to_string(),
        resume_path: None,
        last_turn_id: None,
    })
    .unwrap();
    assert!(!s.contains("lastTurnId"));
}

#[test]
fn effort_level_xhigh_serializes_without_underscore() {
    assert_eq!(
        serde_json::to_string(&EffortLevel::Xhigh).unwrap(),
        "\"xhigh\""
    );
    let e: EffortLevel = serde_json::from_str("\"xhigh\"").unwrap();
    assert_eq!(e, EffortLevel::Xhigh);
}

#[test]
fn external_session_page_null_next_offset() {
    let v = json!({ "sessions": [], "total": 0, "nextOffset": null });
    roundtrip::<ExternalSessionPage>(v);
}

#[test]
fn session_result_context_tokens_optional() {
    // absent contextTokens → None → omitted on the way back out
    // (SessionResult keys are snake_case except the camelCase contextTokens)
    roundtrip::<SessionResult>(json!({ "subtype": "success", "is_error": false }));
    // explicit number survives
    roundtrip::<SessionResult>(json!({ "contextTokens": 12345, "is_error": false }));
    // explicit null collapses to None (absent) on re-serialize
    let r: SessionResult = serde_json::from_value(json!({ "contextTokens": null })).unwrap();
    assert_eq!(r.context_tokens, None);
    assert!(!serde_json::to_string(&r).unwrap().contains("contextTokens"));
}

#[test]
fn clamp_matches_ts_logic() {
    use EffortLevel as E;
    // requested supported → itself
    assert_eq!(
        clamp_effort_to_supported(E::High, &[E::Low, E::Medium, E::High], None),
        Some(E::High)
    );
    // not supported, default supported → default
    assert_eq!(
        clamp_effort_to_supported(E::Max, &[E::Low, E::Medium, E::High], Some(E::Medium)),
        Some(E::Medium)
    );
    // not supported, no usable default → highest ≤ requested
    assert_eq!(
        clamp_effort_to_supported(E::High, &[E::Low, E::Medium], None),
        Some(E::Medium)
    );
    // requested below everything → lowest supported
    assert_eq!(
        clamp_effort_to_supported(E::None, &[E::Medium, E::High], None),
        Some(E::Medium)
    );
    // empty → None
    assert_eq!(clamp_effort_to_supported(E::High, &[], None), None);
}
