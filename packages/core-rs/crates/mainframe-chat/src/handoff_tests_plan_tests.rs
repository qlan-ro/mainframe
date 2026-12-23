//! Which segments a handoff covers, how much room the target has for it, and
//! which items take that room.

use mainframe_types::segment::{
    HandoffStrategy, NativeSessionRecord, SegmentKind, SegmentLayout, SegmentRecord,
};

use crate::handoff::budget::*;
use crate::handoff::items::{HandoffItem, ItemKind};
use crate::handoff::plan::{needs_fresh_fallback, plan_coverage};
use crate::handoff::select::{item_cost, select};

/// Claude (ns_c) → Codex (ns_x) → Claude again (ns_c, returning) → a reset.
fn layout() -> SegmentLayout {
    let segment = |ordinal, native: &str, kind| SegmentRecord {
        id: format!("s{ordinal}"),
        ordinal,
        native_session_ref: native.into(),
        kind,
        ..Default::default()
    };
    let native = |id: &str, adapter: &str| NativeSessionRecord {
        id: id.into(),
        adapter_id: adapter.into(),
        native_session_id: Some(format!("{id}-session")),
        ..Default::default()
    };
    SegmentLayout {
        moved: None,
        segments: vec![
            segment(0, "ns_c", SegmentKind::Initial),
            segment(1, "ns_x", SegmentKind::ProviderSwitch),
            segment(2, "ns_c", SegmentKind::ProviderSwitch),
            segment(3, "ns_c", SegmentKind::ContextReset),
        ],
        natives: vec![native("ns_c", "claude"), native("ns_x", "codex")],
        handoffs: vec![],
    }
}

#[test]
fn a_returning_session_gets_a_delta_and_every_other_target_the_full_history() {
    use HandoffStrategy::{Delta, Full};
    let owned = layout();
    let mut borrowed = layout();
    borrowed.natives[0].borrowed_from_chat_id = Some("parent".into());
    for (name, layout, target, transcript_present, expected) in [
        ("first segment", &owned, 0, true, None),
        ("context reset", &owned, 3, true, None),
        ("returning session", &owned, 2, true, Some((Delta, vec![1]))),
        (
            "missing transcript",
            &owned,
            2,
            false,
            Some((Full, vec![0, 1])),
        ),
        ("fresh session", &owned, 1, true, Some((Full, vec![0]))),
        (
            "borrowed session",
            &borrowed,
            2,
            true,
            Some((Full, vec![0, 1])),
        ),
    ] {
        let plan = plan_coverage(layout, &layout.segments[target], transcript_present);
        assert_eq!(plan.map(|p| (p.strategy, p.ordinals)), expected, "{name}");
    }

    let delta = plan_coverage(&owned, &owned.segments[2], true).unwrap();
    assert!(needs_fresh_fallback(&delta, 2_047));
    assert!(!needs_fresh_fallback(&delta, 2_048));
}

#[test]
fn the_budget_is_the_room_left_in_the_target_window_up_to_the_cap() {
    let window = |tokens| BudgetInput {
        model_window: Some(tokens),
        ..Default::default()
    };
    for (name, input, expected) in [
        (
            "a known window is capped",
            window(200_000),
            HANDOFF_TOKEN_CAP,
        ),
        (
            "an unknown window is 128k",
            BudgetInput {
                native_used: 90_000,
                ..Default::default()
            },
            128_000 - 32_000 - 90_000,
        ),
        (
            "the session's own window caps the model's",
            BudgetInput {
                native_max: Some(40_000),
                native_used: 20_000,
                ..window(1_000_000)
            },
            40_000 - 16_000 - 20_000,
        ),
        (
            "images and files take their allowances",
            BudgetInput {
                native_used: 20_000,
                images: 2,
                files: 1,
                ..window(64_000)
            },
            64_000 - 16_000 - 20_000 - 2 * 8_192 - 4_096,
        ),
        (
            "the user's text counts",
            BudgetInput {
                user_text_bytes: 20_000,
                ..window(40_000)
            },
            40_000 - 16_000 - 20_000,
        ),
        (
            "a full window",
            BudgetInput {
                native_used: 50_000,
                ..window(10_000)
            },
            0,
        ),
    ] {
        assert_eq!(handoff_budget(&input), expected, "{name}");
    }
}

#[test]
fn native_used_prefers_total_then_input_then_a_text_estimate() {
    for (total, input, expected) in [
        (Some(10), Some(20), 10),
        (None, Some(20), 20),
        (None, Some(0), 100),
        (None, None, 100),
    ] {
        assert_eq!(
            native_used(total, input, 400),
            expected,
            "{total:?} {input:?}"
        );
    }
}

#[test]
fn whole_items_are_chosen_by_priority_and_keep_their_order() {
    let items: Vec<HandoffItem> = [
        (ItemKind::User, "first question"),
        (ItemKind::Assistant, "first answer"),
        (ItemKind::Command, "$ ls"),
        (ItemKind::User, "second question"),
        (ItemKind::Assistant, "second answer"),
        (ItemKind::FileChange, "Edited /a.rs"),
    ]
    .into_iter()
    .map(|(kind, text)| HandoffItem {
        kind,
        turn: 1,
        provider: "Claude".to_string(),
        text: text.to_string(),
    })
    .collect();
    let mut oversized = items.clone();
    oversized[4].text = "x".repeat(5_000);

    for (name, items, room_for, expected) in [
        (
            "all fit",
            &items,
            &[0, 1, 2, 3, 4, 5][..],
            &[0, 1, 2, 3, 4, 5][..],
        ),
        ("last user first", &items, &[4], &[3]),
        (
            "then last assistant, then first user",
            &items,
            &[0, 3, 4],
            &[0, 3, 4],
        ),
        (
            "then newest to oldest",
            &items,
            &[0, 3, 4, 5],
            &[0, 3, 4, 5],
        ),
        (
            "an oversized item goes whole",
            &oversized,
            &[0, 1, 2, 3, 5],
            &[0, 1, 2, 3, 5],
        ),
    ] {
        let room: u64 = room_for.iter().map(|i| item_cost(&items[*i])).sum();
        // The header costs 120 only at its widest counters, (6, 6).
        let selection = select(items, room + 120, |a, b| (a + b) as u64 * 10).unwrap();
        let chosen: Vec<_> = expected.iter().map(|i| items[*i].clone()).collect();
        assert_eq!(selection.items, chosen, "{name}");
        assert_eq!(selection.omitted, items.len() - chosen.len(), "{name}");
    }
}
