//! Where a windowed replay's oldest row starts in its turn (#467).

use super::*;

/// A prompt, then one container of 407 tool calls.
fn one_long_turn() -> FakePort {
    let calls: Vec<Value> = (0..407)
        .map(|i| {
            json!({"type":"tool_call", "id":format!("tool-{i}"), "name":"Read", "input":{},
                "category":"default", "result":{"content":"ok", "isError":false}})
        })
        .collect();
    let mut prompt = dmsg("u1", vec![text("go")]);
    prompt.r#type = DisplayMessageType::User;
    FakePort {
        messages: vec![
            prompt,
            dmsg("big", serde_json::from_value(json!(calls)).unwrap()),
        ],
        ..Default::default()
    }
}

async fn resume(cursor: Value, turn_rows: bool) -> ResumeReplay {
    let port = one_long_turn();
    let log = Mutex::new(RevisionLog::new("epoch".into()));
    let mut request = resume_request(Some(cursor));
    request.params.as_mut().unwrap()["_meta"] =
        json!({ MAINFRAME_META_NAMESPACE: { "window": {"items": 80} } });
    let boundary = log.lock().unwrap().boundary();
    let options = ResumeOptions {
        windowed_history: true,
        turn_rows,
        ..Default::default()
    };
    dispatch_resume_with(request, &port, Some((&log, boundary)), options)
        .await
        .1
}

/// Finding 3: the item budget cuts inside `big`; the count runs to the first
/// item sent, not to the start of its container.
#[tokio::test]
async fn an_item_budget_cut_inside_a_container_counts_to_the_first_item_sent() {
    let replay = resume(json!({"type":"start"}), false).await;
    assert_eq!(replay.items[0].id(), "tool:tool-327");
    // The prompt and tool-0..tool-326.
    assert_eq!(replay.oldest_cut.items, 328);
    assert!(!replay.oldest_cut.leading);
}

/// A full replay that is not a first window counts only for a turn-rows
/// connection.
#[tokio::test]
async fn only_a_turn_rows_connection_pays_for_a_later_windows_edges() {
    let stale = json!({"type":"_mainframe.dev/revision", "epoch":"gone", "revision":3});
    assert_eq!(
        resume(stale.clone(), false).await.oldest_cut,
        Default::default()
    );
    assert_eq!(resume(stale, true).await.oldest_cut.items, 328);
}
