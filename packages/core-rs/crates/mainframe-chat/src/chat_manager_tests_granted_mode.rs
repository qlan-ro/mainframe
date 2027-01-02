//! A mode an answer grants is the one the agent works in from then on.

use super::*;

#[tokio::test]
async fn a_mode_the_answer_grants_becomes_the_chats_mode() {
    let interactive = (Some(ExecutionMode::Default), Some(false));
    for (granted, kept) in [
        (
            mode("acceptEdits"),
            (Some(ExecutionMode::AcceptEdits), Some(false)),
        ),
        (mode("plan"), (Some(ExecutionMode::Default), Some(true))),
        (rule(), interactive),
    ] {
        let mut chat = working_chat("c1", Some("t"), true);
        (chat.permission_mode, chat.plan_mode) = interactive;
        let deps = FakeDeps::with_chats(vec![chat.clone()]);
        let mgr = ChatManager::new(deps.clone());
        seed_active(&mgr, "c1", chat, RecSession::new("c1", true, true));
        let response = serde_json::from_value(json!({
            "requestId": "r1", "toolUseId": "t1", "toolName": "Edit", "behavior": "allow",
            "updatedPermissions": [granted]
        }))
        .unwrap();
        mgr.respond_to_permission("c1", response).await.unwrap();
        let chat = mgr.get_chat("c1").unwrap();
        assert_eq!((chat.permission_mode, chat.plan_mode), kept);
        let saved = deps
            .store
            .updates
            .lock()
            .unwrap()
            .iter()
            .any(|(id, patch)| {
                id == "c1"
                    && patch.plan_mode == kept.1
                    && patch
                        .permission_mode
                        .is_none_or(|mode| Some(mode) == kept.0)
            });
        assert_eq!(saved, kept != interactive);
    }
}
