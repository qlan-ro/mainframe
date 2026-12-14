//! A compressed rows snapshot, and live turn updates, which only a turn-rows
//! client receives (#467).

use std::io::Read;

use base64::Engine as _;

use mainframe_chat::chat_surface::{ChatSurface, ChatSurfaceEvent, TurnStopReason};

use super::*;

fn turn_updates(frames: &[Value]) -> Vec<Value> {
    frames
        .iter()
        .filter(|frame| frame["method"] == "_mainframe.dev/turn_update")
        .map(|frame| frame["params"]["state"].clone())
        .collect()
}

#[tokio::test]
async fn live_turn_updates_reach_only_a_turn_rows_client() {
    let ctx = AppCtx::test_ctx();
    let hub = &ctx.chat.facade_hub;
    let (_, items, mut items_rx) = hub.register("mock-cli".to_string());
    let (_, rows, mut rows_rx) = hub.register("mock-cli".to_string());
    rows.mark_turn_rows_opted_in();
    start_resume(resume_request(1, "chat-1"), &ctx, &items, port(false, None));
    start_resume(resume_request(2, "chat-1"), &ctx, &rows, port(false, None));
    drain(&mut items_rx).await;
    drain(&mut rows_rx).await;

    let chat_id = "chat-1".to_string();
    hub.on_chat_surface_event(ChatSurfaceEvent::TurnStarted {
        chat_id: chat_id.clone(),
        started_at_ms: Some(1),
    });
    hub.on_chat_surface_event(ChatSurfaceEvent::GateRaised {
        chat_id: chat_id.clone(),
        request: gate(),
        background: false,
    });
    hub.on_chat_surface_event(ChatSurfaceEvent::GateResolved {
        chat_id: chat_id.clone(),
        request_id: "req-1".to_string(),
    });
    hub.on_chat_surface_event(ChatSurfaceEvent::TurnFinished {
        chat_id,
        stop_reason: TurnStopReason::Completed,
    });
    hub.flush_connection(&items);
    hub.flush_connection(&rows);
    let item_frames = drain(&mut items_rx).await;
    let row_frames = drain(&mut rows_rx).await;
    assert!(turn_updates(&item_frames).is_empty(), "{item_frames:?}");
    assert_eq!(
        turn_updates(&row_frames),
        [
            json!({"phase": "running", "needsYou": false}),
            json!({"phase": "running", "needsYou": true}),
            json!({"phase": "running", "needsYou": false}),
            json!({"phase": "ended", "end": "finished", "needsYou": false}),
        ]
    );
    let turn_ids: Vec<_> = row_frames
        .iter()
        .filter(|frame| frame["method"] == "_mainframe.dev/turn_update")
        .map(|frame| frame["params"]["turnId"].clone())
        .collect();
    assert!(turn_ids.iter().all(|id| id == "turn:u2"), "{turn_ids:?}");
    // Apart from the turn updates, both clients got the same frames.
    let without = |frames: &[Value]| -> Vec<Value> {
        frames
            .iter()
            .filter(|frame| frame["method"] != "_mainframe.dev/turn_update")
            .cloned()
            .collect()
    };
    assert_eq!(without(&row_frames), without(&item_frames));
}

fn inflate(data: &str) -> Value {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .unwrap();
    let mut text = String::new();
    flate2::read::ZlibDecoder::new(bytes.as_slice())
        .read_to_string(&mut text)
        .unwrap();
    serde_json::from_str(&text).unwrap()
}

#[tokio::test]
async fn a_compressed_rows_snapshot_carries_the_same_rows_in_batches() {
    let ctx = AppCtx::test_ctx();
    let hub = &ctx.chat.facade_hub;
    let (_, plain, mut plain_rx) = hub.register("mock-cli".to_string());
    plain.mark_turn_rows_opted_in();
    let (_, packed, mut packed_rx) = hub.register("mock-cli".to_string());
    packed.mark_turn_rows_opted_in();
    packed.mark_compressed_replay_opted_in();
    start_resume(resume_request(1, "chat-1"), &ctx, &plain, port(false, None));
    let plain_frames = drain(&mut plain_rx).await;
    start_resume(
        resume_request(2, "chat-1"),
        &ctx,
        &packed,
        port(false, None),
    );
    let packed_frames = drain(&mut packed_rx).await;
    let rows = &plain_frames[0]["params"]["rows"];
    let batches = packed_frames[0]["params"]["batches"].as_array().unwrap();
    let mut decoded = Vec::new();
    for batch in batches {
        decoded.extend(
            inflate(batch["data"].as_str().unwrap())
                .as_array()
                .unwrap()
                .clone(),
        );
    }
    assert_eq!(&Value::Array(decoded), rows);
    assert!(packed_frames[0]["params"]["rows"].is_null());
}

fn revision(messages: Vec<mainframe_types::display::DisplayMessage>) -> ChatSurfaceEvent {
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

/// Two runs end before anyone attaches (no listener, no revision log): each
/// end is recorded against its own turn, so the first keeps its stop.
#[tokio::test]
async fn unattended_runs_keep_their_own_ends_for_a_client_that_attaches_later() {
    let ctx = AppCtx::test_ctx();
    let hub = &ctx.chat.facade_hub;
    let all = transcript();
    let run = |stop_reason| {
        hub.on_chat_surface_event(ChatSurfaceEvent::TurnStarted {
            chat_id: "chat-1".to_string(),
            started_at_ms: Some(1),
        });
        hub.on_chat_surface_event(ChatSurfaceEvent::TurnFinished {
            chat_id: "chat-1".to_string(),
            stop_reason,
        });
    };
    hub.on_chat_surface_event(revision(all[..2].to_vec()));
    run(TurnStopReason::Cancelled);
    hub.on_chat_surface_event(revision(all));
    run(TurnStopReason::Completed);

    let (_, rows, mut rows_rx) = hub.register("mock-cli".to_string());
    rows.mark_turn_rows_opted_in();
    start_resume(resume_request(1, "chat-1"), &ctx, &rows, port(false, None));
    let frames = drain(&mut rows_rx).await;
    let snapshot = frames
        .iter()
        .find(|frame| frame["method"] == "_mainframe.dev/turn_rows")
        .unwrap();
    let states: Vec<Value> = snapshot["params"]["rows"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["state"].clone())
        .collect();
    assert_eq!(
        states,
        [
            json!({"phase": "ended", "end": "stopped", "needsYou": false}),
            json!({"phase": "ended", "end": "finished", "needsYou": false}),
        ]
    );
}

#[tokio::test]
async fn resume_reports_current_compaction_even_after_missing_a_phase() {
    use mainframe_chat::chat_surface::CompactionPhase::{Done, Reset, Started};
    let ctx = AppCtx::test_ctx();
    let hub = &ctx.chat.facade_hub;
    let (_, connection, mut rx) = hub.register("mock-cli".into());
    connection.mark_notifications_opted_in();
    let emit = |phase| {
        hub.on_chat_surface_event(ChatSurfaceEvent::Compaction {
            chat_id: "chat-1".into(),
            phase,
        })
    };
    for (id, missed, expected) in [
        (1, Started, "started"),
        (2, Reset, "reset"),
        (3, Done, "reset"),
    ] {
        emit(missed);
        start_resume(
            resume_request(id, "chat-1"),
            &ctx,
            &connection,
            port(true, None),
        );
        let frames = drain(&mut rx).await;
        let phases: Vec<_> = frames
            .iter()
            .filter(|f| f["method"] == "_mainframe.dev/compaction")
            .map(|f| &f["params"]["phase"])
            .collect();
        assert_eq!(phases, [expected]);
        connection.forget_chat("chat-1");
        emit(Started);
    }
}

#[tokio::test]
async fn a_new_compaction_during_resume_survives_the_previous_boundary() {
    use mainframe_chat::chat_surface::CompactionPhase::{Done, Started};
    let ctx = AppCtx::test_ctx();
    let hub = &ctx.chat.facade_hub;
    let (_, connection, mut rx) = hub.register("mock-cli".into());
    connection.mark_notifications_opted_in();
    start_resume(
        resume_request(1, "chat-1"),
        &ctx,
        &connection,
        port(true, None),
    );
    for phase in [Done, Started] {
        hub.on_chat_surface_event(ChatSurfaceEvent::Compaction {
            chat_id: "chat-1".into(),
            phase,
        });
    }
    let mut frames = drain(&mut rx).await;
    hub.flush_connection(&connection);
    frames.extend(drain(&mut rx).await);
    let live = frames
        .iter()
        .skip_while(|f| f["method"] != "_mainframe.dev/queue_state");
    let phases: Vec<_> = live
        .filter(|f| f["method"] == "_mainframe.dev/compaction")
        .map(|f| &f["params"]["phase"])
        .collect();
    assert_eq!(phases, ["done", "started"]);
}
