use super::*;

fn normalize(value: &mut serde_json::Value, project: &str) {
    match value {
        serde_json::Value::Object(map) => {
            for key in ["createdAt", "updatedAt", "timestamp"] {
                if map.contains_key(key) {
                    map.insert(key.into(), "TIME".into());
                }
            }
            for value in map.values_mut() {
                normalize(value, project);
            }
        }
        serde_json::Value::Array(values) => {
            for value in values {
                normalize(value, project);
            }
        }
        serde_json::Value::String(text) => {
            *text = text.replace(project, "PROJECT");
        }
        _ => {}
    }
}

fn project() -> tempfile::TempDir {
    let project = tempfile::tempdir().unwrap();
    for args in [
        vec!["init", "-b", "main"],
        vec![
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@example.invalid",
            "commit",
            "--allow-empty",
            "-m",
            "initial",
        ],
    ] {
        assert!(
            std::process::Command::new("git")
                .args(args)
                .current_dir(project.path())
                .output()
                .unwrap()
                .status
                .success()
        );
    }
    project
}

#[tokio::test]
async fn lifecycle_flows_match_recorded_base_sequences() {
    let project = project();
    let path = project.path().to_str().unwrap();
    let deps = FakeDeps::arc();
    deps.set_project_path(path);
    let manager = ChatManager::new(deps.clone());
    let chat = manager
        .create_chat(NewChat {
            project_id: "p1".into(),
            adapter_id: "claude".into(),
            ..Default::default()
        })
        .await
        .unwrap();
    manager.rename_chat(&chat.id, "renamed").unwrap();
    manager
        .enable_worktree(&chat.id, "main", "golden")
        .await
        .unwrap();
    manager.end_chat(&chat.id).await;
    manager.archive_chat(&chat.id, true).await;
    manager.dispose();
    let mut wire = serde_json::to_value(deps.events()).unwrap();
    normalize(&mut wire, path);
    // Creation enrichment is an intentional, separately pinned wire change.
    if let Some(chat) = wire[0].get_mut("chat").and_then(|c| c.as_object_mut()) {
        for key in [
            "displayStatus",
            "isRunning",
            "worktreeMissing",
            "directoryMissing",
            "backgroundActivity",
        ] {
            chat.remove(key);
        }
    }
    let actual = serde_json::to_string_pretty(&wire).unwrap();
    assert_eq!(
        actual,
        include_str!("../tests/fixtures/flow_events.json").trim()
    );
}

#[tokio::test]
async fn fork_to_worktree_records_its_new_base_and_disabling_clears_it() {
    let project = project();
    let deps = FakeDeps::arc();
    deps.set_project_path(project.path().to_str().unwrap());
    let manager = ChatManager::new(deps.clone());
    let chat = manager
        .create_chat(NewChat {
            project_id: "p1".into(),
            adapter_id: "claude".into(),
            ..Default::default()
        })
        .await
        .unwrap();

    let fork = manager
        .fork_to_worktree(&chat.id, "main", "feature")
        .await
        .unwrap();
    let bound = manager.get_chat(&fork).unwrap();
    assert_eq!(bound.branch_name.as_deref(), Some("feature"));
    assert_eq!(bound.base_branch.as_deref(), Some("main"));
    manager.disable_worktree(&fork).await.unwrap();
    assert_eq!(manager.get_chat(&fork).unwrap().base_branch, None);
}

#[tokio::test]
async fn a_message_sent_while_its_worktree_is_created_reaches_the_agent_in_the_worktree() {
    let project = project();
    let mut chat = test_chat("c1");
    chat.vendor_session_id = Some("sess-1".into());
    let deps = FakeDeps::with_chats(vec![chat.clone()]);
    deps.set_project_path(project.path().to_str().unwrap());
    deps.set_session_to_return(Arc::new(crate::test_support::FakeSession {
        spawn_ok: true,
        ..Default::default()
    }));
    let manager = ChatManager::new(deps.clone());
    let in_project = RecSession::new("c1", true, true);
    seed_active(&manager, "c1", chat, in_project.clone());

    let mut enabling = std::pin::pin!(manager.enable_worktree("c1", "main", "feature"));
    std::future::poll_fn(|cx| {
        assert!(enabling.as_mut().poll(cx).is_pending());
        std::task::Poll::Ready(())
    })
    .await;
    let (enabled, sent) = tokio::join!(enabling, manager.send_message("c1", "hi", None, None));

    enabled.unwrap();
    sent.unwrap();
    let cut_off = in_project.send_message_calls.lock().unwrap().clone();
    assert!(cut_off.is_empty(), "{cut_off:?}");
    assert!(manager.is_chat_working("c1"));
    let worktree = manager.get_chat("c1").unwrap().worktree_path.unwrap();
    let sessions = deps.created_sessions();
    let started: Vec<_> = sessions.iter().map(|s| s.project_path.as_str()).collect();
    assert_eq!(started, [worktree.as_str()]);
}

#[path = "fork_worktree_failure_tests.rs"]
mod fork_worktree_failure_tests;
