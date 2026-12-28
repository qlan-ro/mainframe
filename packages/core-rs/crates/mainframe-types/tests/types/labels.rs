//! Stored step-kind strings and the provider-switch divider labels.

use mainframe_types::automation::AutomationStepKind as Kind;
use mainframe_types::segment::{
    HandoffStatus, HandoffStrategy, HandoffSummary, ProviderSwitchMarker, SegmentKind,
    SegmentTotals,
};

#[test]
fn step_kinds_keep_their_stored_wire_strings() {
    for (wire, expected, marker) in [
        ("ask_agent", Kind::AskAgent, false),
        ("ask_me", Kind::AskMe, false),
        ("run_action", Kind::RunAction, false),
        ("notify", Kind::Notify, false),
        ("set_variable", Kind::SetVariable, false),
        ("wait", Kind::Wait, false),
        ("break", Kind::Break, false),
        ("if", Kind::If, false),
        ("repeat", Kind::Repeat, false),
        ("loop", Kind::Loop, false),
        ("retry", Kind::Retry, false),
        ("parallel", Kind::Parallel, false),
        ("retry_attempt", Kind::RetryAttempt, true),
        ("branch_outcome", Kind::BranchOutcome, true),
        ("repeat_watermark", Kind::RepeatWatermark, true),
        ("condition_outcome", Kind::ConditionOutcome, true),
    ] {
        let quoted = format!("\"{wire}\"");
        assert_eq!(
            serde_json::from_str::<Kind>(&quoted).unwrap(),
            expected,
            "{wire}"
        );
        assert_eq!(serde_json::to_string(&expected).unwrap(), quoted, "{wire}");
        assert_eq!(Kind::from(wire), expected, "{wire} via &str");
        assert_eq!(Kind::from(wire.to_string()), expected, "{wire} via String");
        assert_eq!(expected.is_engine_marker(), marker, "{wire} marker");
    }
    let legacy: Kind = serde_json::from_str("\"custom_legacy_kind\"").unwrap();
    assert!(matches!(&legacy, Kind::Other(raw) if raw.as_str() == "custom_legacy_kind"));
    assert_eq!(legacy, Kind::from("custom_legacy_kind"));
    assert_eq!(
        serde_json::to_string(&legacy).unwrap(),
        "\"custom_legacy_kind\""
    );
    assert!(!Kind::from("branch").is_engine_marker());
}

fn marker(resumed: bool, handoff: Option<(u32, u32, bool)>) -> ProviderSwitchMarker {
    ProviderSwitchMarker {
        moved: None,
        segment_id: "seg_1".into(),
        kind: SegmentKind::ProviderSwitch,
        from_adapter_id: "claude".into(),
        to_adapter_id: "codex".into(),
        from_adapter_name: "Claude".into(),
        to_adapter_name: "Codex".into(),
        to_model: None,
        resumed,
        previous: SegmentTotals::default(),
        handoff: handoff.map(|(items, omitted, fresh)| HandoffSummary {
            id: "ho_1".into(),
            strategy: HandoffStrategy::Full,
            status: HandoffStatus::Delivered,
            item_count: items,
            omitted_count: omitted,
            fell_back_to_fresh: fresh,
        }),
    }
}

/// Mirrors `providerSwitchLabel` in `packages/types/src/segment.ts`.
#[test]
fn every_divider_state_has_its_label() {
    let mut reset = marker(false, None);
    reset.kind = SegmentKind::ContextReset;
    reset.to_adapter_name = "Claude".into();
    for (marker, expected) in [
        (
            marker(false, None),
            "Switched to Codex · context hands off with your next message",
        ),
        (
            marker(false, Some((12, 3, false))),
            "Switched to Codex · it has the conversation so far, with 3 items left out",
        ),
        (
            marker(true, None),
            "Back to Codex · resumes its earlier session with your next message",
        ),
        (
            marker(true, Some((1, 0, false))),
            "Back to Codex · resumed earlier session · caught up",
        ),
        (
            marker(false, Some((4, 0, true))),
            "Back to Codex · new session · it has the conversation so far",
        ),
        (reset, "New Claude session · earlier context cleared"),
    ] {
        assert_eq!(marker.label(), expected);
    }
}
