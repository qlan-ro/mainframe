use super::*;

#[tokio::test]
async fn a_sub_agents_own_history_is_its_steps_alone() {
    let dir = tempdir().unwrap();
    let fake = write_fake_app_server(dir.path(), &dir.path().join("log"), COLLAB_SERVER);
    let session = session(Some("thread-1"), None, &fake);
    let (_db, registry) = common::temp_registry(&[]);
    session.set_scan_deps(mainframe_adapter_codex::CodexScanDeps {
        question_records: None,
        registry,
        rollout: mainframe_adapter_codex::rollout_reader::RolloutReaderDeps {
            sessions_root: Some(dir.path().into()),
        },
    });

    let steps = session.load_subagent_history("task".into()).await.unwrap();

    assert_eq!(message_texts(&steps), ["CHILD STEP"]);
    let rendered = serde_json::to_string(&*steps).unwrap();
    assert!(!rendered.contains("parentToolUseId"), "{rendered}");
    assert_eq!(steps[0].metadata.as_ref().unwrap()["turnGroup"], "cm1");
    assert!(session.load_subagent_history("other".into()).await.is_err());
}

#[tokio::test]
async fn a_sub_agent_spanning_pages_is_one_card_equal_to_the_whole_read() {
    let dir = tempdir().unwrap();
    let capture = dir.path().join("capture.jsonl");
    let fake = write_fake_app_server(dir.path(), &capture, COLLAB_SERVER);
    let session = session(Some("thread-1"), None, &fake);

    let rollout = dir.path().join("rollout-thread-1.jsonl");
    let spawn = serde_json::json!({"type":"response_item","payload":{
        "type":"function_call","namespace":"collaboration","name":"spawn_agent",
        "call_id":"task","arguments":serde_json::json!({"message":"Check the greeting export."}).to_string()
    }});
    std::fs::write(&rollout, format!("{spawn}\n")).unwrap();
    let (_db, registry) = common::temp_registry(&[("thread-1", None, None, rollout.to_str())]);
    session.set_scan_deps(mainframe_adapter_codex::CodexScanDeps {
        question_records: None,
        registry,
        rollout: mainframe_adapter_codex::rollout_reader::RolloutReaderDeps {
            sessions_root: Some(dir.path().into()),
        },
    });

    // The first page names the child without opening it, so paging goes on
    // to the turn that does, even though the caller was already satisfied.
    let page = window(&session, |_| true).await.expect("the CLI pages");
    let whole = session.load_history().await.unwrap();

    assert!(!page.older);
    let rendered = serde_json::to_string(&page.messages).unwrap();
    assert!(
        rendered.contains("Check the greeting export."),
        "{rendered}"
    );
    assert!(rendered.contains("CHILD STEP"), "{rendered}");
    assert_eq!(shape(&page.messages), shape(&whole));
    let requests = captured_requests(&capture);
    assert!(requests_with_method(&requests, "thread/read").is_empty());
    assert_eq!(
        requests_with_method(&requests, "thread/turns/list").len(),
        8
    );
}
