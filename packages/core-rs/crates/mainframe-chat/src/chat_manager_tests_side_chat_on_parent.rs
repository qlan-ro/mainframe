use super::*;

/// A side chat has no row, so its delegated agent, that agent's questions and its own turns show on its parent.
#[tokio::test]
async fn a_parent_carries_its_side_chats_delegated_work_and_latest_change() {
    let deps = FakeDeps::with_chats(vec![parent_chat("c1")]);
    let mgr = ChatManager::new(deps.clone());
    let mut side = mgr.open_side_chat("c1").await.unwrap();
    let parent = || mgr.get_chat("c1").unwrap();
    assert_eq!(parent().side_chat_updated_at, Some(side.updated_at.clone()));

    side.orchestration.active_child_ids = vec!["child".into()];
    side.updated_at = "2027-01-01T00:00:00.000Z".into();
    let cell = Arc::new(Mutex::new(ActiveChat::new(side.clone(), None)));
    mgr.shared.active_chats.insert(side.id.clone(), cell);
    assert_eq!(parent().side_chat_running, Some(true));
    assert_eq!(parent().side_chat_waiting, Some(false));
    assert_eq!(parent().side_chat_updated_at, Some(side.updated_at.clone()));

    let request = serde_json::from_value(serde_json::json!({
        "requestId": "req", "toolName": "Bash", "toolUseId": "tool", "input": {}, "suggestions": []
    }));
    let mut permissions = mgr.shared.permissions.lock().unwrap();
    permissions.enqueue("child", request.unwrap());
    drop(permissions);
    assert_eq!(parent().side_chat_waiting, Some(true));

    deps.clear_events();
    mgr.emit_chat_updated(&side.id);
    let told: Vec<_> = deps
        .events()
        .into_iter()
        .filter_map(|event| match event {
            DaemonEvent::ChatUpdated { chat, .. } => Some((chat.id, chat.side_chat_updated_at)),
            _ => None,
        })
        .collect();
    let expected = [
        ("c1".to_owned(), Some(side.updated_at.clone())),
        (side.id.clone(), None),
    ];
    assert_eq!(told, expected);
}
