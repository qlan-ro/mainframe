//! Round-trip tests for the B1 ThreadItem variants: `subAgentActivity`,
//! `dynamicToolCall`, `enteredReviewMode`, `exitedReviewMode`, `imageView`,
//! `sleep`, `hookPrompt`. Field shapes come from the codex 0.144.3 ts-rs schema
//! (`ThreadItem.ts` at tag `rust-v0.144.3`), not hand-guessed.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use mainframe_adapter_codex::item_types::{ThreadItem, WebSearchAction};
use serde_json::json;

fn parse(v: serde_json::Value) -> ThreadItem {
    serde_json::from_value(v).expect("item must deserialize")
}

// --- Lenient-unknown belongs to the ThreadReadTurn.items seam, not bare ThreadItem ---
//
// A bare `serde_json::from_str::<ThreadItem>` on an unrecognized `type` correctly
// hard-errors (internally-tagged enum working as designed). #502's tolerance lives
// in `deserialize_lenient_items` on `ThreadReadTurn.items`.

// webSearch.action

/// Gate 4: an action-only payload must deserialize (`query` defaults) rather
/// than being dropped by `deserialize_lenient_items` — see thread_item_variants.rs.
#[test]
fn web_search_missing_query_deserializes_instead_of_being_dropped() {
    let item = parse(json!({
        "id": "ws2",
        "type": "webSearch",
        "action": { "type": "openPage", "url": "https://example.com" },
    }));
    match item {
        ThreadItem::WebSearch(w) => assert_eq!(w.query, ""),
        other => panic!("expected WebSearch, got {other:?}"),
    }
}

#[test]
fn sub_agent_activity_tolerates_an_unknown_extra_field() {
    let item = parse(json!({
        "id": "sa1",
        "type": "subAgentActivity",
        "kind": "interacted",
        "agentThreadId": "child_1",
        "agentPath": "agents/reviewer",
        "somethingNew": 42,
    }));
    assert!(matches!(item, ThreadItem::SubAgentActivity(_)));
}

#[test]
fn web_search_open_page_action_round_trips() {
    let item = parse(json!({
        "id": "ws1",
        "type": "webSearch",
        "query": "",
        "action": { "type": "openPage", "url": "https://v2.tauri.app/develop/calling-rust/" },
    }));
    match item {
        ThreadItem::WebSearch(w) => match w.action {
            Some(WebSearchAction::OpenPage { url }) => {
                assert_eq!(url, "https://v2.tauri.app/develop/calling-rust/");
            }
            other => panic!("expected OpenPage, got {other:?}"),
        },
        other => panic!("expected WebSearch, got {other:?}"),
    }
}
