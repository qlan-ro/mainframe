use super::*;

#[tokio::test]
async fn failed_restart_rejects_recovered_permission_answer() {
    let deps = FakeDeps::with_chats(vec![test_chat("chat-1")]);
    deps.set_project_path("/tmp");
    deps.set_session_to_return(Arc::new(mainframe_adapter_api::test_support::FakeSession {
        spawn_errno: Some(24),
        ..Default::default()
    }));
    let shared = ChatShared::new(deps);
    let collab = Collaborators::build(&shared, &Arc::new(OnceLock::new()));
    shared
        .permissions
        .lock_recover()
        .enqueue("chat-1", request("r1"));
    let result = collab
        .permission_handler
        .respond_to_permission("chat-1", allow("r1"))
        .await;
    assert!(matches!(result, Err(PermissionError::Restart(_))));
}
