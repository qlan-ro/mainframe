//! Tests for `adapter.rs`, kept apart so that file stays under 300 lines.

use super::*;

#[test]
fn adapter_trait_resolves_a_plan_mode_handler() {
    assert!(Adapter::create_plan_mode_handler(&MockCliAdapter::default()).is_some());
}

#[test]
fn a_second_identity_renames_the_adapter_and_its_recordings_key() {
    let default = MockCliAdapter::default();
    assert_eq!((default.id(), default.name()), ("mock-cli", "Mock CLI"));
    assert_eq!(default.recording_key_var(), None);

    let second = MockCliAdapter::default().with_identity("mock-cli-b", "Mock CLI B");
    assert_eq!((second.id(), second.name()), ("mock-cli-b", "Mock CLI B"));
    assert_eq!(
        second.recording_key_var().as_deref(),
        Some("E2E_RECORDING_KEY_MOCK_CLI_B")
    );
}

/// The provider-switch e2e registers `mock-cli-b`; its sessions and skills must
/// carry that id, or message metadata and idle compaction see the first mock.
#[tokio::test]
async fn a_second_identity_tags_its_sessions_and_skills() {
    let adapter = MockCliAdapter::default().with_identity("mock-cli-b", "Mock CLI B");
    let session = adapter.create_session(SessionOptions {
        project_path: "/tmp/project".to_string(),
        chat_id: None,
        mainframe_chat_id: "chat-1".to_string(),
        session_file_path: None,
        fork_source: None,
    });
    assert_eq!(session.adapter_id(), "mock-cli-b");

    let project = tempfile::tempdir().unwrap();
    let agents = project.path().join(".claude/agents");
    std::fs::create_dir_all(&agents).unwrap();
    std::fs::write(agents.join("planner.md"), "# Plans\n").unwrap();
    let listed = adapter
        .skills()
        .unwrap()
        .list_agents(project.path().to_string_lossy().into_owned())
        .await
        .unwrap();
    assert_eq!(listed[0].adapter_id, "mock-cli-b");
}

#[test]
fn sanitizes_fixture_keys() {
    assert_eq!(sanitize_key(" chat / branch -- test "), "chat-branch-test");
}

#[test]
fn no_persistence_defaults_to_false() {
    assert!(!Adapter::capabilities(&MockCliAdapter::default()).no_persistence);
}

#[test]
fn with_no_persistence_reports_the_requested_value() {
    let adapter = MockCliAdapter::default().with_no_persistence(true);
    assert!(Adapter::capabilities(&adapter).no_persistence);
}

#[test]
fn fork_capability_and_pin_follow_the_constructor_flag() {
    let uncapable = MockCliAdapter::default();
    assert!(!Adapter::capabilities(&uncapable).fork);

    let capable = MockCliAdapter::default().with_fork_capable(true);
    assert!(Adapter::capabilities(&capable).fork);
}

fn pin_request(cut: Option<&str>) -> ForkPinRequest {
    ForkPinRequest {
        source_session_id: "sess-1".to_string(),
        cwd: "/tmp".to_string(),
        session_file_path: None,
        dest_dir: "/tmp/snap".to_string(),
        cut: cut.map(|id| mainframe_adapter_api::ForkCut {
            vendor_message_id: id.to_string(),
        }),
    }
}

#[tokio::test]
async fn pin_records_the_request_and_carries_the_cut() {
    let adapter = MockCliAdapter::default().with_fork_capable(true);
    let source = adapter
        .pin_fork_point(pin_request(Some("mock-history-4")))
        .await
        .unwrap();
    assert_eq!(source.last_turn_id.as_deref(), Some("mock-history-4"));
    assert_eq!(
        adapter.last_pin_request(),
        Some(pin_request(Some("mock-history-4")))
    );

    let whole = adapter.pin_fork_point(pin_request(None)).await.unwrap();
    assert_eq!(whole.last_turn_id, None);
}
