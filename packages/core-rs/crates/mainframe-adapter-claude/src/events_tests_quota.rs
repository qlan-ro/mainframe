use super::*;

#[test]
fn rate_limit_event_emits_a_normalized_provider_quota_via_on_provider_quota() {
    let s = session();
    let sink = RecordingSink::default();
    feed(
        &s,
        &sink,
        serde_json::json!({
            "type": "rate_limit_event",
            "rate_limit_info": { "rateLimitType": "five_hour", "utilization": 0.42, "resetsAt": 1_789_999_999i64 },
        }),
    );
    let rec = sink.r();
    assert_eq!(rec.provider_quota.len(), 1);
    let (adapter_id, quota) = &rec.provider_quota[0];
    assert_eq!(adapter_id, "claude");
    let session = quota.session.as_ref().unwrap();
    assert_eq!(
        session.kind,
        mainframe_types::adapter::QuotaWindowKind::Session
    );
    assert_eq!(session.used_percent, 42.0);
    assert_eq!(session.resets_at, Some(1_789_999_999_000));
    assert_eq!(session.label, None);
    assert!(session.observed_at.is_some());
}

#[test]
fn rate_limit_event_without_usable_utilization_emits_nothing() {
    let s = session();
    let sink = RecordingSink::default();
    feed(
        &s,
        &sink,
        serde_json::json!({
            "type": "rate_limit_event",
            "rate_limit_info": { "status": "allowed", "rateLimitType": "five_hour" },
        }),
    );
    assert!(sink.r().provider_quota.is_empty());
}

#[test]
fn rate_limit_event_from_an_endpoint_session_is_not_reported_as_claude_quota() {
    let s = session();
    s.set_endpoint_for_test();
    let sink = RecordingSink::default();
    feed(
        &s,
        &sink,
        serde_json::json!({
            "type": "rate_limit_event",
            "rate_limit_info": { "rateLimitType": "five_hour", "utilization": 0.42, "resetsAt": 1_789_999_999i64 },
        }),
    );
    assert!(sink.r().provider_quota.is_empty());
}
