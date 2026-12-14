//! `plan_switch`: new segment, delete-pending-and-reactivate, returning to
//! the newest owned session, missing transcripts, borrowed rows, settings.

use mainframe_types::adapter::EffortLevel;
use mainframe_types::chat::{Chat, SessionTuning};
use mainframe_types::segment::{OpenNative, SegmentKind, SegmentLayout};
use mainframe_types::settings::ExecutionMode;

use super::*;
use crate::segments::switch_plan::{SwitchPlanInput, plan_switch};

fn chat(adapter: &str) -> Chat {
    let mut chat = crate::test_support::test_chat("chat_1");
    chat.adapter_id = adapter.into();
    chat.model = Some("claude-model".into());
    chat.permission_mode = Some(ExecutionMode::Auto);
    chat.plan_mode = Some(true);
    chat
}

fn input<'a>(chat: &'a Chat, layout: &'a SegmentLayout, target: &'a str) -> SwitchPlanInput<'a> {
    SwitchPlanInput {
        chat,
        layout,
        target_adapter: target,
        requested_model: None,
        requested_tuning: None,
        default_model: Some("codex-default"),
        target: mainframe_types::adapter::AdapterCapabilities {
            plan_mode: true,
            ..Default::default()
        },
        now: "2026-10-06T10:00:00Z",
        new_segment_id: "seg_new",
        new_native_id: "ns_new",
    }
}

/// One Claude segment that ran.
fn claude_only() -> SegmentLayout {
    let mut layout = c_x_c();
    layout.segments.truncate(1);
    layout.segments[0].closed_at = None;
    layout.segments[0].turn_count = 3;
    layout.natives.truncate(1);
    layout.handoffs.clear();
    layout
}

#[test]
fn switching_away_closes_the_active_segment_and_opens_a_fresh_one() {
    let chat = chat("claude");
    let layout = claude_only();
    let commit = plan_switch(&input(&chat, &layout, "codex")).unwrap();
    let closed = commit.close_active.unwrap();
    assert_eq!(
        (closed.segment_id.as_str(), closed.model.as_deref()),
        ("s0", Some("claude-model"))
    );
    let open = commit.open_segment.unwrap();
    assert_eq!(open.kind, SegmentKind::ProviderSwitch);
    assert_eq!(
        open.native,
        OpenNative::Fresh {
            id: "ns_new".into(),
            adapter_id: "codex".into()
        }
    );
    // Default model, auto dropped to default, plan mode kept.
    assert_eq!(commit.settings.model.as_deref(), Some("codex-default"));
    assert_eq!(
        commit.settings.permission_mode,
        Some(ExecutionMode::Default)
    );
    assert!(commit.settings.plan_mode);
}

#[test]
fn switching_back_before_sending_deletes_the_pending_segment_and_reactivates() {
    let chat = chat("codex");
    let mut layout = claude_only();
    layout.segments[0].closed_at = Some("t".into());
    let mut pending = segment("s1", 1, "ns_x", SegmentKind::ProviderSwitch);
    pending.closed_at = None;
    layout.segments.push(pending);
    layout.natives.push(native("ns_x", "codex", None));
    let commit = plan_switch(&input(&chat, &layout, "claude")).unwrap();
    let deletion = commit.delete_pending.unwrap();
    assert_eq!(
        (deletion.segment_id.as_str(), deletion.native_ref.as_deref()),
        ("s1", Some("ns_x"))
    );
    assert_eq!(commit.reactivate_segment_id.as_deref(), Some("s0"));
    assert!(commit.open_segment.is_none());
    assert!(commit.close_active.is_none());
}

#[test]
fn returning_picks_the_newest_owned_session_and_restores_its_snapshot() {
    let chat = chat("codex");
    let mut layout = claude_only();
    layout.segments[0].closed_at = Some("t".into());
    layout.natives[0].model = Some("claude-old".into());
    layout.natives[0].tuning = Some(SessionTuning {
        fast: Some(Some(true)),
        ..Default::default()
    });
    let mut codex = segment("s1", 1, "ns_x", SegmentKind::ProviderSwitch);
    codex.closed_at = None;
    codex.turn_count = 1;
    layout.segments.push(codex);
    layout.natives.push(native("ns_x", "codex", Some("x-1")));
    let commit = plan_switch(&input(&chat, &layout, "claude")).unwrap();
    assert_eq!(
        commit.open_segment.unwrap().native,
        OpenNative::Existing("ns_c".into())
    );
    assert_eq!(commit.settings.model.as_deref(), Some("claude-old"));
    assert_eq!(commit.settings.fast, Some(true));
}

#[test]
fn a_missing_transcript_or_borrowed_row_is_never_the_return_target() {
    for (missing, borrowed) in [(true, false), (false, true)] {
        let chat = chat("codex");
        let mut layout = claude_only();
        layout.segments[0].closed_at = Some("t".into());
        layout.natives[0].transcript_missing = missing;
        layout.natives[0].borrowed_from_chat_id = borrowed.then(|| "parent".into());
        let mut codex = segment("s1", 1, "ns_x", SegmentKind::ProviderSwitch);
        codex.closed_at = None;
        codex.turn_count = 1;
        layout.segments.push(codex);
        layout.natives.push(native("ns_x", "codex", Some("x-1")));
        let commit = plan_switch(&input(&chat, &layout, "claude")).unwrap();
        assert!(matches!(
            commit.open_segment.unwrap().native,
            OpenNative::Fresh { .. }
        ));
    }
}

#[test]
fn the_request_overrides_the_returning_snapshot() {
    let chat = chat("claude");
    let layout = claude_only();
    let tuning = SessionTuning {
        ultracode: Some(Some(true)),
        ..Default::default()
    };
    let mut i = input(&chat, &layout, "codex");
    i.requested_model = Some("codex-pro");
    i.requested_tuning = Some(&tuning);
    i.target.auto_mode = true;
    let commit = plan_switch(&i).unwrap();
    assert_eq!(commit.settings.model.as_deref(), Some("codex-pro"));
    assert_eq!(commit.settings.ultracode, Some(true));
    // A target that supports auto keeps it.
    assert_eq!(commit.settings.permission_mode, Some(ExecutionMode::Auto));
}

#[test]
fn a_switch_to_a_provider_without_unattended_narrows_only_that_mode() {
    let layout = claude_only();
    for (from, expected) in [
        (ExecutionMode::Yolo, ExecutionMode::Default),
        (ExecutionMode::Auto, ExecutionMode::Auto),
    ] {
        let mut chat = chat("claude");
        chat.permission_mode = Some(from);
        let mut i = input(&chat, &layout, "agy");
        i.target.no_unattended = true;
        i.target.auto_mode = true;
        assert_eq!(
            plan_switch(&i).unwrap().settings.permission_mode,
            Some(expected)
        );
    }
}

#[test]
fn the_default_model_alias_normalizes_to_none() {
    let chat = chat("claude");
    let layout = claude_only();
    let mut i = input(&chat, &layout, "codex");
    i.requested_model = Some("default");
    i.default_model = None;
    assert_eq!(plan_switch(&i).unwrap().settings.model, None);
}

#[test]
fn requested_tuning_patches_the_returning_snapshot_field_by_field() {
    let chat = chat("codex");
    let mut layout = claude_only();
    layout.segments[0].closed_at = Some("t".into());
    layout.natives[0].tuning = Some(SessionTuning {
        effort: Some(Some(EffortLevel::Low)),
        fast: Some(Some(true)),
        ultracode: Some(Some(true)),
        adaptive_thinking: Some(Some(true)),
    });
    let mut codex = segment("s1", 1, "ns_x", SegmentKind::ProviderSwitch);
    codex.closed_at = None;
    codex.turn_count = 1;
    layout.segments.push(codex);
    layout.natives.push(native("ns_x", "codex", Some("x-1")));
    let high = Some(EffortLevel::High);
    let low = Some(EffortLevel::Low);
    let cases = [
        ("no tuning", None, (low, Some(true), Some(true), Some(true))),
        (
            "effort only",
            Some(r#"{"effort":"high"}"#),
            (high, Some(true), Some(true), Some(true)),
        ),
        (
            "explicit false",
            Some(r#"{"fast":false}"#),
            (low, Some(false), Some(true), Some(true)),
        ),
        (
            "explicit null",
            Some(r#"{"ultracode":null}"#),
            (low, Some(true), None, Some(true)),
        ),
    ];
    for (name, json, expected) in cases {
        let tuning = json.map(|j| serde_json::from_str::<SessionTuning>(j).unwrap());
        let mut i = input(&chat, &layout, "claude");
        i.requested_tuning = tuning.as_ref();
        let s = plan_switch(&i).unwrap().settings;
        assert_eq!(
            (s.effort, s.fast, s.ultracode, s.adaptive_thinking),
            expected,
            "{name}"
        );
    }
}

#[test]
fn a_fresh_target_takes_only_the_requested_tuning() {
    let chat = chat("claude");
    let layout = claude_only();
    let tuning: SessionTuning = serde_json::from_str(r#"{"effort":"high"}"#).unwrap();
    let mut i = input(&chat, &layout, "codex");
    i.requested_tuning = Some(&tuning);
    let s = plan_switch(&i).unwrap().settings;
    assert_eq!(
        (s.effort, s.fast, s.ultracode, s.adaptive_thinking),
        (Some(EffortLevel::High), None, None, None)
    );
}
