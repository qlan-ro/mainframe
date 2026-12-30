//! The cuts `fork_chat`'s own tests cannot reach: every unsent flag, and a cut
//! counted only inside the latest provider segment.

use std::collections::HashMap;

use mainframe_types::chat::{ChatMessage, ChatMessageType};
use mainframe_types::segment::{ProviderSwitchMarker, SegmentTotals};
use serde_json::{Value, json};

use super::*;

fn msg(id: &str, r#type: ChatMessageType, metadata: Option<(&str, Value)>) -> ChatMessage {
    ChatMessage {
        id: id.to_string(),
        chat_id: "c1".to_string(),
        r#type,
        content: Vec::new(),
        timestamp: String::new(),
        metadata: metadata.map(|(key, value)| HashMap::from([(key.to_string(), value)])),
    }
}

fn conversation(ids: &[&str]) -> Vec<ChatMessage> {
    ids.iter()
        .flat_map(|id| {
            [
                msg(id, ChatMessageType::User, None),
                msg(&format!("{id}-reply"), ChatMessageType::Assistant, None),
            ]
        })
        .collect()
}

/// `before`, a switch to Codex (or a reset) as segment "s1", then `after`.
fn switched(kind: SegmentKind, before: &[&str], after: &[&str]) -> Vec<ChatMessage> {
    let marker = ProviderSwitchMarker {
        moved: None,
        segment_id: "s1".into(),
        kind,
        from_adapter_id: "claude".into(),
        to_adapter_id: "codex".into(),
        from_adapter_name: "Claude".into(),
        to_adapter_name: "Codex".into(),
        to_model: None,
        resumed: false,
        previous: SegmentTotals::default(),
        handoff: None,
    };
    let divider = crate::segments::divider::divider_message("c1", marker, "t");
    [conversation(before), vec![divider], conversation(after)].concat()
}

#[test]
fn a_cut_resolves_to_the_transcripts_id_or_names_its_refusal() {
    let then_unsent = |key, value| {
        let unsent = msg("unsent", ChatMessageType::User, Some((key, value)));
        [conversation(&["u1", "u2"]), vec![unsent]].concat()
    };
    let queued = then_unsent("queued", json!(true));
    let pending = then_unsent("pending", json!(true));
    let failed = then_unsent("error", json!("boom"));
    let disk = conversation(&["disk-1", "disk-2"]);

    let codex = switched(
        SegmentKind::ProviderSwitch,
        &["u1", "u2"],
        &["x1", "x2", "x3"],
    );
    let reset = switched(
        SegmentKind::ContextReset,
        &["u1", "u2"],
        &["x1", "x2", "x3"],
    );
    // The earlier segment holds another number of messages on disk, so only a
    // count within the latest segment lines the two lists up.
    let codex_disk = switched(
        SegmentKind::ProviderSwitch,
        &["u1"],
        &["item-1", "item-2", "item-3"],
    );

    let before_switch = ForkChatError::BeforeProviderSwitch("Codex".into());
    for (name, live, disk, id, expected) in [
        (
            "queued",
            &queued,
            &queued,
            "unsent",
            Err(ForkChatError::MessageNotSent),
        ),
        (
            "pending",
            &pending,
            &pending,
            "unsent",
            Err(ForkChatError::MessageNotSent),
        ),
        (
            "failed",
            &failed,
            &failed,
            "unsent",
            Err(ForkChatError::MessageNotSent),
        ),
        (
            "a queued prompt shifts no ordinal",
            &queued,
            &disk,
            "u2",
            Ok("disk-2"),
        ),
        (
            "before the switch",
            &codex,
            &codex,
            "u2",
            Err(before_switch),
        ),
        (
            "opens a reset segment",
            &reset,
            &reset,
            "x1",
            Err(ForkChatError::BeforeContextReset),
        ),
        (
            "ordinal within the latest segment",
            &codex,
            &codex_disk,
            "x3",
            Ok("item-3"),
        ),
    ] {
        let resolved = resolve_segment_fork_cut(live, disk, id);
        assert_eq!(resolved, expected.map(str::to_string), "{name}");
    }
}
