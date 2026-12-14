//! A turn-rows client across a reconnect and a live revision (#467 review
//! round): every turn it may hold stale is re-stamped, and a sub-agent card
//! stays cut on every path.

use mainframe_chat::chat_surface::{ChatSurface, ChatSurfaceEvent, TurnStopReason};

use super::*;

fn revision(messages: Vec<DisplayMessage>) -> ChatSurfaceEvent {
    ChatSurfaceEvent::DisplayRevision {
        chat_id: "chat-1".to_string(),
        delta: mainframe_display::DisplayDelta {
            full: true,
            changes: Vec::new(),
            len: messages.len(),
            snapshot: mainframe_display::DisplaySnapshot::new(messages),
            stats: mainframe_display::ProjectionStats::default(),
        },
        streaming: None,
    }
}

fn turn_updates(frames: &[Value]) -> Vec<Value> {
    frames
        .iter()
        .filter(|frame| frame["method"] == "_mainframe.dev/turn_update")
        .map(|frame| frame["params"].clone())
        .collect()
}

/// Blocker 1: turn u2 ends with no item changing while the client is gone,
/// then turn u3 starts. The reconnect re-stamps u2 as well as u3.
#[tokio::test]
async fn a_reconnect_restamps_a_turn_that_ended_while_the_client_was_gone() {
    let ctx = mock_chat_ctx().await;
    let hub = &ctx.chat.facade_hub;
    let (first_id, first, mut first_rx) = hub.register("mock-cli".to_string());
    first.mark_turn_rows_opted_in();
    first.mark_revision_cursors_opted_in();
    hub.on_chat_surface_event(ChatSurfaceEvent::TurnStarted {
        chat_id: "chat-1".to_string(),
        started_at_ms: Some(1),
    });
    start_resume(resume_request(1, "chat-1"), &ctx, &first, port(true, None));
    let seen = drain(&mut first_rx).await;
    let reply = seen.iter().find(|frame| frame["id"] == 1).unwrap();
    let cursor = reply["result"]["_meta"]["_mainframe.dev"]["cursor"].clone();
    assert_eq!(seen[0]["params"]["rows"][1]["state"]["phase"], "running");
    hub.unregister(&first_id);

    hub.on_chat_surface_event(ChatSurfaceEvent::TurnFinished {
        chat_id: "chat-1".to_string(),
        stop_reason: TurnStopReason::Completed,
    });
    let mut later = transcript();
    later.push(message(
        "u3",
        "user",
        json!([{"type": "text", "text": "three"}]),
    ));
    later.push(message(
        "a3",
        "assistant",
        json!([{"type": "text", "text": "on it"}]),
    ));
    let (_, second, mut second_rx) = hub.register("mock-cli".to_string());
    second.mark_turn_rows_opted_in();
    second.mark_revision_cursors_opted_in();
    let mut request = resume_request(2, "chat-1");
    request.params.as_mut().unwrap()["replayFrom"] = json!({"type": "_mainframe.dev/revision", "epoch": cursor["epoch"], "revision": cursor["revision"]});
    let port = Arc::new(Port {
        messages: later,
        running: true,
        pending: Vec::new(),
    });
    start_resume(request, &ctx, &second, port);
    let frames = drain(&mut second_rx).await;
    assert_eq!(
        turn_updates(&frames),
        [
            json!({"sessionId": "chat-1", "turnId": "turn:u2",
                "state": {"phase": "ended", "end": "finished", "needsYou": false}}),
            json!({"sessionId": "chat-1", "turnId": "turn:u3",
                "state": {"phase": "running", "needsYou": false}}),
        ],
        "{frames:?}"
    );
}

/// Blocker 3: a live revision reaching a turn-rows client diffs against the
/// cut card it holds, so it never re-creates the steps the snapshot left out.
#[tokio::test]
async fn a_live_revision_keeps_the_card_cut_for_a_turn_rows_client() {
    let ctx = mock_chat_ctx().await;
    let hub = &ctx.chat.facade_hub;
    let (_, connection, mut rx) = hub.register("mock-cli".to_string());
    connection.mark_turn_rows_opted_in();
    start_resume(
        resume_request(1, "chat-1"),
        &ctx,
        &connection,
        port(false, None),
    );
    let snapshot = drain(&mut rx).await;
    // Finding 9: the reply counts what the client was sent.
    let sent: usize = snapshot[0]["params"]["rows"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["items"].as_array().unwrap().len())
        .sum();
    let reply = snapshot.iter().find(|frame| frame["id"] == 1).unwrap();
    assert_eq!(
        reply["result"]["_meta"]["_mainframe.dev"]["itemCount"],
        sent
    );

    let mut grown = transcript();
    let steps: Vec<_> = (0..6).map(|i| tool(&format!("step-{i}"))).collect();
    grown[3] = message(
        "a2",
        "assistant",
        json!([{"type":"task_group","agentId":"task","taskArgs":{},"calls":steps}]),
    );
    hub.on_chat_surface_event(revision(grown));
    hub.flush_connection(&connection);
    let live = drain(&mut rx).await;
    let created: Vec<&str> = live
        .iter()
        .filter_map(|frame| {
            let update = &frame["params"]["update"];
            update["toolCallId"]
                .as_str()
                .or_else(|| update["messageId"].as_str())
        })
        .collect();
    assert!(created.contains(&"tool:step-5"), "{live:?}");
    for omitted in ["tool:step-0", "tool:step-1"] {
        assert!(
            !created.contains(&omitted),
            "{omitted} re-created: {live:?}"
        );
    }
}

/// Finding 4: with nobody attached but a revision log recording, a turn that
/// finishes binds its end to itself, and the next snapshot shows it.
#[tokio::test]
async fn a_turn_that_ends_with_no_listener_keeps_its_end() {
    let ctx = mock_chat_ctx().await;
    let hub = &ctx.chat.facade_hub;
    let (first_id, first, mut first_rx) = hub.register("mock-cli".to_string());
    first.mark_turn_rows_opted_in();
    first.mark_revision_cursors_opted_in();
    start_resume(resume_request(1, "chat-1"), &ctx, &first, port(false, None));
    drain(&mut first_rx).await;
    hub.unregister(&first_id);

    let mut later = transcript();
    later.push(message(
        "u3",
        "user",
        json!([{"type": "text", "text": "three"}]),
    ));
    later.push(message(
        "a3",
        "assistant",
        json!([{"type": "text", "text": "no"}]),
    ));
    hub.on_chat_surface_event(ChatSurfaceEvent::TurnStarted {
        chat_id: "chat-1".to_string(),
        started_at_ms: Some(1),
    });
    hub.on_chat_surface_event(revision(later.clone()));
    hub.on_chat_surface_event(ChatSurfaceEvent::TurnFinished {
        chat_id: "chat-1".to_string(),
        stop_reason: TurnStopReason::Error,
    });

    let (_, second, mut second_rx) = hub.register("mock-cli".to_string());
    second.mark_turn_rows_opted_in();
    let port = Arc::new(Port {
        messages: later,
        running: false,
        pending: Vec::new(),
    });
    start_resume(resume_request(2, "chat-1"), &ctx, &second, port);
    let frames = drain(&mut second_rx).await;
    let rows = frames[0]["params"]["rows"].as_array().unwrap();
    let states: Vec<(&Value, &Value)> = rows
        .iter()
        .map(|row| (&row["turnId"], &row["state"]))
        .collect();
    assert_eq!(states[2].0, "turn:u3");
    assert_eq!(
        *states[2].1,
        json!({"phase": "ended", "end": "error", "needsYou": false})
    );
    assert_eq!(*states[1].1, json!({"phase": "ended", "needsYou": false}));
}
