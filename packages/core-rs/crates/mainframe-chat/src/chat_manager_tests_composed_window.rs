//! A composed chat's first window read from its newest segments
//! (`segments/compose_window.rs`): every window, at every depth, is the tail
//! of the full compose, and older segments stay unread until a window
//! reaches them.
use super::super::segment_fake::{FakeStore, native, segment};
use super::*;
use crate::segments::compose::compose;
use mainframe_acp::turn_window::TurnIndex;
use mainframe_types::chat::ChatMessageType;
use mainframe_types::content::LeafContent;
use mainframe_types::segment::{SegmentKind, SegmentLayout};
use std::collections::HashMap;

/// One native session's transcript and whether its adapter pages it.
struct Transcript {
    provider_id: &'static str,
    messages: Vec<ChatMessage>,
    pages: bool,
}

fn text(id: &str, kind: ChatMessageType, body: String, n: usize) -> ChatMessage {
    ChatMessage {
        id: id.into(),
        chat_id: "provider".into(),
        r#type: kind,
        content: vec![MessageContent::Leaf(LeafContent::Text {
            text: body,
            parent_tool_use_id: None,
        })],
        timestamp: format!("2026-11-29T00:{:02}:{:02}Z", n / 60, n % 60),
        metadata: None,
    }
}

/// `turns` prompt/reply pairs named `<prefix><n>`, the first prompt opening
/// with the handoff block for `opens` when set.
fn turns(prefix: &str, start: usize, turns: usize, opens: Option<&str>) -> Vec<ChatMessage> {
    (0..turns)
        .flat_map(|turn| {
            let n = start + turn * 2;
            let mut prompt = format!("question {n}");
            if let (0, Some(segment)) = (turn, opens) {
                prompt = format!(
                    "<mainframe-context-handoff segment=\"{segment}\" handoff=\"h\" strategy=\"full\">\nctx\n</mainframe-context-handoff>\n\n{prompt}"
                );
            }
            [
                text(&format!("{prefix}{n}"), ChatMessageType::User, prompt, n),
                text(
                    &format!("{prefix}{}", n + 1),
                    ChatMessageType::Assistant,
                    format!("answer {n}"),
                    n + 1,
                ),
            ]
        })
        .collect()
}

/// Pages of three messages, newest first.
fn paged(messages: &[ChatMessage]) -> Vec<Vec<ChatMessage>> {
    messages.rchunks(3).map(<[ChatMessage]>::to_vec).collect()
}

fn layout(parts: &[(&str, &str)], natives: &[(&str, &str, &str)]) -> SegmentLayout {
    let mut segments: Vec<_> = parts
        .iter()
        .enumerate()
        .map(|(ordinal, (id, native_ref))| {
            let kind = if ordinal == 0 {
                SegmentKind::Initial
            } else {
                SegmentKind::ProviderSwitch
            };
            let mut s = segment(id, ordinal as u32, native_ref, kind);
            s.start_marker = (ordinal > 0).then(|| id.to_string());
            s
        })
        .collect();
    segments.last_mut().unwrap().closed_at = None;
    SegmentLayout {
        segments,
        natives: natives
            .iter()
            .map(|(id, adapter, provider)| native(id, adapter, Some(provider)))
            .collect(),
        handoffs: vec![],
    }
}

/// Claude (read whole, as a short transcript is) → Codex (paged).
fn claude_then_codex() -> (SegmentLayout, Vec<Transcript>) {
    let layout = layout(
        &[("s0", "ns_c"), ("s1", "ns_x")],
        &[("ns_c", "claude", "c-1"), ("ns_x", "codex", "x-1")],
    );
    let transcripts = vec![
        Transcript {
            provider_id: "c-1",
            messages: turns("c", 0, 5, None),
            pages: false,
        },
        Transcript {
            provider_id: "x-1",
            messages: turns("x", 100, 5, Some("s1")),
            pages: true,
        },
    ];
    (layout, transcripts)
}

/// Codex (paged) → Claude (paged, as a long transcript is).
fn codex_then_claude() -> (SegmentLayout, Vec<Transcript>) {
    let layout = layout(
        &[("s0", "ns_x"), ("s1", "ns_c")],
        &[("ns_x", "codex", "x-1"), ("ns_c", "claude", "c-1")],
    );
    let transcripts = vec![
        Transcript {
            provider_id: "x-1",
            messages: turns("x", 0, 5, None),
            pages: true,
        },
        Transcript {
            provider_id: "c-1",
            messages: turns("c", 100, 4, Some("s1")),
            pages: true,
        },
    ];
    (layout, transcripts)
}

/// Several switches: `a` backs the first and the third segment (resumed,
/// split by its marker), `b` and `d` one each.
fn several_switches() -> (SegmentLayout, Vec<Transcript>) {
    let layout = layout(
        &[
            ("s0", "ns_a"),
            ("s1", "ns_b"),
            ("s2", "ns_a"),
            ("s3", "ns_d"),
        ],
        &[
            ("ns_a", "claude", "a-1"),
            ("ns_b", "codex", "b-1"),
            ("ns_d", "codex", "d-1"),
        ],
    );
    let mut first = turns("a", 0, 3, None);
    first.extend(turns("a", 100, 2, Some("s2")));
    let transcripts = vec![
        Transcript {
            provider_id: "a-1",
            messages: first,
            pages: false,
        },
        Transcript {
            provider_id: "b-1",
            messages: turns("b", 0, 3, Some("s1")),
            pages: true,
        },
        Transcript {
            provider_id: "d-1",
            messages: turns("d", 0, 3, Some("s3")),
            pages: true,
        },
    ];
    (layout, transcripts)
}

/// A manager over a composed chat `c1`, and each native session by provider id.
fn composed_manager(
    (layout, transcripts): (SegmentLayout, Vec<Transcript>),
) -> (
    Arc<FakeDeps>,
    ChatManager,
    HashMap<&'static str, Arc<FakeSession>>,
) {
    let mut chat = test_chat("c1");
    let active = layout.active().unwrap().native_session_ref.clone();
    let active = layout.native(&active).unwrap();
    chat.adapter_id = active.adapter_id.clone();
    chat.vendor_session_id = active.native_session_id.clone();
    let deps = FakeDeps::with_chats(vec![chat]);
    deps.set_segment_store(FakeStore::with_layout(layout));
    let mut sessions = HashMap::new();
    for t in transcripts {
        let session = Arc::new(FakeSession {
            pager: FakePages {
                pages: if t.pages {
                    paged(&t.messages)
                } else {
                    Vec::new()
                },
                ..Default::default()
            },
            history: t.messages,
            history_loads: Some(Arc::new(AtomicUsize::new(0))),
            ..Default::default()
        });
        deps.adapters
            .sessions_by_native
            .lock()
            .unwrap()
            .insert(t.provider_id.into(), session.clone());
        sessions.insert(t.provider_id, session);
    }
    let manager = ChatManager::new(deps.clone());
    (deps, manager, sessions)
}

fn reads(session: &FakeSession) -> usize {
    session
        .history_loads
        .as_ref()
        .unwrap()
        .load(Ordering::SeqCst)
        + session.pager.requests.lock().unwrap().len()
}

#[tokio::test]
async fn every_window_of_a_composed_chat_is_the_tail_of_its_full_compose() {
    for fixture in [
        claude_then_codex as fn() -> _,
        codex_then_claude,
        several_switches,
    ] {
        let (deps, manager, _) = composed_manager(fixture());
        deps.adapters.real_display.store(true, Ordering::SeqCst);
        let chat = deps.chats_get("c1").unwrap().unwrap();
        let layout = deps.segment_store().unwrap().layout("c1").unwrap();
        let full = compose(deps.as_ref(), &chat, &layout).await.messages;
        let full = deps.prepare_messages_for_client("c1", &full, None);
        let index = TurnIndex::new(&full);

        // Each segment turn total also exercises an exact switch boundary.
        for wanted in 1..=index.count() + 1 {
            let window = manager
                .adapter_first_window_by("c1", 2, &|m| TurnIndex::new(m).count() >= wanted)
                .await
                .unwrap();
            let start =
                TurnIndex::new(&window.messages).start_before(window.messages.len(), wanted);
            let expected = index.start_before(full.len(), wanted);
            assert_eq!(
                window.messages[start..],
                full[expected..],
                "window of {wanted} turns"
            );
            assert_eq!(window.has_older || start > 0, expected > 0);
        }
    }
}

#[tokio::test]
async fn a_window_the_newest_segment_fills_leaves_older_transcripts_unread() {
    let (_, manager, sessions) = composed_manager(claude_then_codex());

    assert!(manager.adapter_window_candidate("c1").await);
    let window = manager.adapter_first_window("c1", 4).await.unwrap();

    assert!(window.has_older);
    assert_eq!(
        reads(&sessions["c-1"]),
        0,
        "the Claude segment is never read"
    );
    assert_eq!(
        sessions["x-1"]
            .history_loads
            .as_ref()
            .unwrap()
            .load(Ordering::SeqCst),
        0
    );
    assert!(manager.shared.messages.lock().unwrap().get("c1").is_none());
}

#[tokio::test]
async fn the_full_compose_after_a_composed_window_holds_it_without_a_resync() {
    for fixture in [
        claude_then_codex as fn() -> _,
        codex_then_claude,
        several_switches,
    ] {
        let (deps, _, _) = composed_manager(fixture());
        deps.adapters.real_display.store(true, Ordering::SeqCst);
        let surface = Arc::new(Resyncs::default());
        let manager = ChatManager::new(deps.clone()).with_chat_surface(surface.clone());

        let window = manager.adapter_first_window("c1", 7).await.unwrap();
        manager.load_chat("c1").await;

        let full = manager.get_messages("c1").await;
        let display = deps.prepare_messages_for_client("c1", &full, None);
        let tail = &display[display.len() - window.messages.len()..];
        assert_eq!(window.messages, tail);
        assert_eq!(surface.0.load(Ordering::SeqCst), 0);
    }
}

#[tokio::test]
async fn a_failed_segment_page_declines_and_full_history_loads_both_segments() {
    let (_, manager, sessions) = composed_manager(claude_then_codex());
    sessions["x-1"].pager.fail.store(true, Ordering::SeqCst);

    assert!(manager.adapter_window_candidate("c1").await);
    assert!(manager.adapter_first_window("c1", 4).await.is_none());
    assert_eq!(reads(&sessions["c-1"]), 0);

    manager.load_chat("c1").await;
    let full = manager.get_messages("c1").await;
    assert_eq!(full.len(), 21);
    assert_eq!(full[10].id, "segdiv-s1");
    assert_eq!(reads(&sessions["c-1"]), 1);
    assert_eq!(reads(&sessions["x-1"]), 1);
}

#[tokio::test]
async fn a_window_marker_missing_its_leading_switch_triggers_a_resync() {
    let (deps, manager, _) = composed_manager(claude_then_codex());
    deps.adapters.real_display.store(true, Ordering::SeqCst);
    let surface = Arc::new(Resyncs::default());
    let manager = manager.with_chat_surface(surface.clone());
    let window = manager
        .adapter_first_window_by("c1", 2, &|m| TurnIndex::new(m).count() >= 5)
        .await
        .unwrap();
    assert_eq!(window.messages[0].id, "segdiv-s1");
    manager.shared.history_cache.mark_window(
        "c1",
        crate::window_marker::fingerprint(&window.messages[1..]),
    );

    manager.load_chat("c1").await;
    assert_eq!(surface.0.load(Ordering::SeqCst), 1);
}

#[tokio::test]
async fn a_composed_chat_on_one_native_session_keeps_the_full_restore() {
    let mut fixture = several_switches();
    fixture
        .0
        .segments
        .retain(|s| s.native_session_ref == "ns_a");
    fixture.0.segments.last_mut().unwrap().closed_at = None;
    let (_, manager, _) = composed_manager(fixture);

    assert!(!manager.adapter_window_candidate("c1").await);
}
