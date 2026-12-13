use super::*;
use mainframe_adapter_codex::{CodexScanDeps, rollout_reader::RolloutReaderDeps};
use serde_json::json;

fn legacy_children_server(paged_parent: bool, wrong_id: bool) -> String {
    let turns = json!([{"id":"parent-turn", "status":"completed", "items":[
        {"type":"subAgentActivity", "id":"task-1", "kind":"started", "agentThreadId":"child-1"},
        {"type":"subAgentActivity", "id":"task-2", "kind":"started", "agentThreadId":"child-2"}
    ]}]);
    let parent = json!({"thread":{"id":"thread-1", "turns":turns}});
    let page = json!({"data":turns, "nextCursor":null});
    format!(
        r#"    thread/turns/list)
      if [ '{paged_parent}' = 'true' ] && printf '%s' "$line" | grep -q '"threadId":"thread-1"'; then
        printf '{{"id":%s,"result":{page}}}\n' "$id"
      else
        printf '{{"id":%s,"error":{{"code":-32601,"message":"Method not found"}}}}\n' "$id"
      fi
      ;;
    thread/read)
      if printf '%s' "$line" | grep -q '"threadId":"thread-1"'; then
        printf '{{"id":%s,"result":{parent}}}\n' "$id"
      else
        child=$(printf '%s' "$line" | sed -n 's/.*"threadId":"\([^"]*\)".*/\1/p')
        if [ '{wrong_id}' = 'true' ] && [ "$child" = 'child-2' ]; then child=other; fi
        printf '{{"id":%s,"result":{{"thread":{{"id":"%s","turns":[{{"id":"child-turn","status":"completed","items":[{{"type":"agentMessage","id":"reply","text":"CHILD STEP"}}]}}]}}}}}}\n' "$id" "$child"
      fi
      ;;
"#
    )
}

#[tokio::test]
async fn child_reads_share_the_executables_paging_fallback() {
    for (name, paged_parent, wrong_id, probes, expected_steps) in [
        ("parent learns", false, false, 1, 2),
        ("first child learns", true, false, 2, 2),
        ("unrelated child history is excluded", true, true, 2, 1),
    ] {
        let dir = tempdir().unwrap();
        let capture = dir.path().join("capture.jsonl");
        let server = legacy_children_server(paged_parent, wrong_id);
        let fake = write_fake_app_server(dir.path(), &capture, &server);
        let session = session(Some("thread-1"), None, &fake);
        let (_db, registry) = common::temp_registry(&[]);
        session.set_scan_deps(CodexScanDeps {
            registry,
            question_records: Some(dir.path().into()),
            rollout: RolloutReaderDeps {
                sessions_root: Some(dir.path().into()),
            },
        });
        let messages = session.load_history().await.unwrap();
        let steps = message_texts(&messages)
            .iter()
            .filter(|text| text.as_str() == "CHILD STEP")
            .count();
        assert_eq!(steps, expected_steps, "{name}");
        let requests = captured_requests(&capture);
        assert_eq!(
            requests_with_method(&requests, "thread/turns/list").len(),
            probes,
            "{name}"
        );
        let reads = requests_with_method(&requests, "thread/read");
        for child in ["child-1", "child-2"] {
            assert_eq!(
                reads
                    .iter()
                    .filter(|r| r["params"]["threadId"] == child)
                    .count(),
                1,
                "{name}: {child}"
            );
        }
        assert!(!session.will_page_history().await, "{name}");
    }
}
