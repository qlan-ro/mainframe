use super::*;
use mainframe_adapter_codex::{CodexScanDeps, rollout_reader::RolloutReaderDeps};
use serde_json::json;

fn legacy_children_server(paged_parent: bool) -> String {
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
        printf '{{"id":%s,"result":{{"thread":{{"id":"child","turns":[{{"id":"child-turn","status":"completed","items":[{{"type":"agentMessage","id":"reply","text":"CHILD STEP"}}]}}]}}}}}}\n' "$id"
      fi
      ;;
"#
    )
}

#[tokio::test]
async fn child_reads_share_the_executables_paging_fallback() {
    for (name, paged_parent, probes) in
        [("parent learns", false, 1), ("first child learns", true, 2)]
    {
        let dir = tempdir().unwrap();
        let capture = dir.path().join("capture.jsonl");
        let fake =
            write_fake_app_server(dir.path(), &capture, &legacy_children_server(paged_parent));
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
        assert_eq!(steps, 2, "{name}");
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
