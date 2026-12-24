//! Sub-agents opened from any segment of a chat: each native session keeps
//! only the agents it ran.
use super::provider_switch::text_message;
use super::segment_fake::{FakeStore, native, segment};
use super::*;
use mainframe_types::segment::{SegmentKind, SegmentLayout};

/// A chat that ran `scout` on Claude, cleared its context and ran `builder`,
/// then moved to Codex.
fn chat_with_agents() -> ChatManager {
    std::fs::create_dir_all("/tmp/test").expect("create the fake project dir");
    let mut chat = test_chat("c1");
    chat.adapter_id = "codex".into();
    chat.vendor_session_id = Some("x-1".into());
    let deps = FakeDeps::with_chats(vec![chat]);
    let mut layout = SegmentLayout {
        segments: vec![
            segment("s0", 0, "ns_c", SegmentKind::Initial),
            segment("s1", 1, "ns_d", SegmentKind::ContextReset),
            segment("s2", 2, "ns_x", SegmentKind::ProviderSwitch),
        ],
        natives: vec![
            native("ns_c", "claude", Some("c-1")),
            native("ns_d", "claude", Some("d-1")),
            native("ns_x", "codex", Some("x-1")),
        ],
        ..Default::default()
    };
    layout.segments[2].closed_at = None;
    deps.set_segment_store(FakeStore::with_layout(layout));
    for (session, agent) in [("c-1", "scout"), ("d-1", "builder"), ("x-1", "helper")] {
        let row = text_message(agent, ChatMessageType::Assistant, agent);
        let session_of = crate::test_support::FakeSession {
            subagents: [(agent.to_string(), Arc::new(vec![row]))].into(),
            ..Default::default()
        };
        let mut sessions = deps.adapters.sessions_by_native.lock().unwrap();
        sessions.insert(session.into(), Arc::new(session_of));
    }
    ChatManager::new(deps)
}

#[tokio::test]
async fn a_sub_agent_opens_from_whichever_session_of_the_chat_ran_it() {
    let manager = chat_with_agents();
    for agent in ["scout", "builder", "helper"] {
        let shown = manager.get_subagent_history("c1", agent.into()).await;
        let shown: Vec<_> = shown.unwrap().into_iter().map(|m| m.id).collect();
        assert_eq!(shown, [agent]);
    }
    let unknown = manager.get_subagent_history("c1", "nobody".into()).await;
    assert!(unknown.is_err());
}
