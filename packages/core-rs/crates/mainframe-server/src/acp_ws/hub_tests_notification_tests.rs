//! Out-of-band notification passthrough cases for `FacadeHub` — retry markers,
//! queue changes, transcript-cleared, compaction ends, and usage — split out of
//! `tests.rs`.

use mainframe_chat::chat_surface::{CompactionEnd, CompactionPhase, TurnStopReason};
use mainframe_types::adapter::ContextUsage;
use serde_json::json;

use super::*;

#[tokio::test]
async fn a_retry_marker_lands_on_the_next_upsert_for_attached_sessions() {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".to_string());
    conn.mark_notifications_opted_in();
    hub.attach(&conn, "chat-1");

    hub.on_chat_surface_event(ChatSurfaceEvent::Retry {
        chat_id: "chat-1".to_string(),
        attempt: 1,
        reason: Some("overloaded_error".to_string()),
    });
    hub.on_chat_surface_event(revision("chat-1", "Retried once and completed."));

    let frames = drain(&mut rx);
    assert_eq!(frames.len(), 2, "{frames:?}");
    // The status notification leaves first; the marker still rides the upsert.
    assert_eq!(frames[0]["method"], json!("_mainframe.dev/retry_status"));
    // The marker shares the namespace object with the encoder's ItemMeta
    // (timestamp/containerId/…), so assert its keys rather than the whole map.
    let ns = &frames[1]["params"]["update"]["_meta"]["_mainframe.dev"];
    assert_eq!(ns["attempt"], json!(1));
    assert_eq!(ns["reason"], json!("overloaded_error"));
}

#[tokio::test]
async fn a_retry_with_no_following_upsert_still_reaches_the_client() {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".to_string());
    conn.mark_notifications_opted_in();
    hub.attach(&conn, "chat-1");
    hub.on_chat_surface_event(ChatSurfaceEvent::Retry {
        chat_id: "chat-2".to_string(),
        attempt: 1,
        reason: None,
    });

    hub.on_chat_surface_event(ChatSurfaceEvent::Retry {
        chat_id: "chat-1".to_string(),
        attempt: 2,
        reason: Some("Reconnecting... 2/5".to_string()),
    });

    let frames = drain(&mut rx);
    assert_eq!(
        frames.len(),
        1,
        "only the attached chat is told: {frames:?}"
    );
    assert_eq!(frames[0]["method"], json!("_mainframe.dev/retry_status"));
    assert_eq!(
        frames[0]["params"],
        json!({
            "sessionId": "chat-1", "attempt": 2, "maxAttempts": 5, "reason": "Reconnecting... 2/5"
        })
    );
}

#[tokio::test]
async fn queue_changes_notify_attached_connections_with_the_full_snapshot() {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".to_string());
    conn.mark_notifications_opted_in();
    hub.attach(&conn, "chat-1");

    hub.on_chat_surface_event(ChatSurfaceEvent::QueueChanged {
        chat_id: "chat-1".to_string(),
        refs: vec![mainframe_types::chat::QueuedMessageRef {
            attempt: None,
            delivery: None,
            pause_reason: None,
            held_by_work: None,
            message_id: "m1".to_string(),
            chat_id: "chat-1".to_string(),
            uuid: "u1".to_string(),
            content: "queued text".to_string(),
            attachment_ids: None,
            timestamp: "2026-08-29T00:00:00.000Z".to_string(),
            steered: None,
        }],
    });
    hub.on_chat_surface_event(ChatSurfaceEvent::QueueChanged {
        chat_id: "chat-2".to_string(),
        refs: Vec::new(),
    });

    let frames = drain(&mut rx);
    assert_eq!(
        frames.len(),
        1,
        "only the attached chat notifies: {frames:?}"
    );
    assert_eq!(frames[0]["method"], json!("_mainframe.dev/queue_state"));
    assert_eq!(frames[0]["params"]["sessionId"], json!("chat-1"));
    assert_eq!(frames[0]["params"]["refs"][0]["uuid"], json!("u1"));
    assert_eq!(
        frames[0]["params"]["refs"][0]["content"],
        json!("queued text")
    );
}

#[tokio::test]
async fn transcript_cleared_notifies_attached_connections() {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".to_string());
    conn.mark_notifications_opted_in();
    hub.attach(&conn, "chat-1");

    hub.on_chat_surface_event(ChatSurfaceEvent::TranscriptCleared {
        chat_id: "chat-1".to_string(),
    });
    hub.on_chat_surface_event(ChatSurfaceEvent::TranscriptCleared {
        chat_id: "chat-2".to_string(),
    });

    let frames = drain(&mut rx);
    assert_eq!(
        frames.len(),
        1,
        "only the attached chat notifies: {frames:?}"
    );
    assert_eq!(
        frames[0]["method"],
        json!("_mainframe.dev/transcript_cleared")
    );
    assert_eq!(frames[0]["params"]["sessionId"], json!("chat-1"));
}

/// The compaction each frame reports, as its ID and status.
fn compactions(frames: &[Value]) -> Vec<(String, String)> {
    let updates = frames.iter().map(|frame| &frame["params"]["update"]);
    updates
        .filter(|update| update["sessionUpdate"] == "compaction_update")
        .map(|update| {
            let field = |key: &str| update[key].as_str().unwrap().to_string();
            (field("compactionId"), field("status"))
        })
        .collect()
}

/// Every compaction a chat reported running ends exactly once, a new one
/// ending the one it replaced, and a boundary ends its own with no frame.
#[tokio::test]
async fn each_running_compaction_gets_exactly_one_end() {
    use CompactionPhase::{Completed, Ended, Started};
    let started = |id: &str| Started { id: id.into() };
    let ended = |id: &str, end| Ended { id: id.into(), end };
    let finished = |reason| ChatSurfaceEvent::TurnFinished {
        chat_id: "chat-1".into(),
        stop_reason: reason,
    };
    let phase = |phase| ChatSurfaceEvent::Compaction {
        chat_id: "chat-1".into(),
        phase,
    };
    #[rustfmt::skip]
    let cases = [
        ("cancelled", vec![phase(started("a")), phase(ended("a", CompactionEnd::Cancelled)), phase(ended("a", CompactionEnd::Failed)), finished(TurnStopReason::Error)], vec![("a", "in_progress"), ("a", "cancelled")]),
        ("turn stopped", vec![phase(started("a")), finished(TurnStopReason::Cancelled), finished(TurnStopReason::Error)], vec![("a", "in_progress"), ("a", "cancelled")]),
        ("turn completed", vec![phase(started("a")), finished(TurnStopReason::Completed)], vec![("a", "in_progress"), ("a", "failed")]),
        ("replaced", vec![phase(started("a")), phase(started("b")), phase(Completed { id: Some("b".into()) })], vec![("a", "in_progress"), ("a", "failed"), ("b", "in_progress")]),
        ("another boundary", vec![phase(started("a")), phase(Completed { id: None }), phase(ended("a", CompactionEnd::Failed))], vec![("a", "in_progress"), ("a", "failed")]),
    ];
    for (case, events, expected) in cases {
        let hub = hub();
        let (_id, conn, mut rx) = hub.register("mock-cli".to_string());
        hub.attach(&conn, "chat-1");
        for event in events {
            hub.on_chat_surface_event(event);
        }
        let expected: Vec<_> = expected
            .iter()
            .map(|(id, status)| (id.to_string(), status.to_string()))
            .collect();
        assert_eq!(compactions(&drain(&mut rx)), expected, "{case}");
    }
}

/// Nothing restates progress after a page load, so the load delivers what it buffered.
#[tokio::test]
async fn a_page_load_delivers_the_progress_raised_while_it_was_in_flight() {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".to_string());
    conn.mark_windowed_history_opted_in();
    let messages: Vec<_> = (0..120)
        .map(|i| display_message(&format!("m{i}"), "text"))
        .collect();
    let mut containers = mainframe_acp::encoder::encode_containers(&messages, None);
    containers[..80].iter_mut().for_each(Vec::clear);
    hub.begin_resume(&conn, "chat-1");
    hub.reset_session(&conn, "chat-1", seed(&containers, &reply(1)), |_| {});
    let before = "message:0:top:m80";
    let stream = hub.begin_history_page(&conn, "chat-1", before).unwrap();
    let params = serde_json::from_value(json!({"sessionId": "chat-1", "before": before})).unwrap();
    let page = mainframe_acp::history_page::prepare(&messages, &params, Default::default());
    drain(&mut rx);
    hub.on_chat_surface_event(ChatSurfaceEvent::Compaction {
        chat_id: "chat-1".into(),
        phase: CompactionPhase::Started { id: "a".into() },
    });
    hub.finish_history_page(&conn, "chat-1", None, stream, None, page);
    let expected = vec![("a".to_string(), "in_progress".to_string())];
    assert_eq!(compactions(&drain(&mut rx)), expected);
}

#[tokio::test]
async fn usage_events_become_usage_updates() {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".to_string());
    hub.attach(&conn, "chat-1");

    hub.on_chat_surface_event(ChatSurfaceEvent::Usage {
        chat_id: "chat-1".to_string(),
        usage: ContextUsage {
            percentage: 1.5,
            total_tokens: 3_000,
            max_tokens: 200_000,
            ..Default::default()
        },
    });

    let frames = drain(&mut rx);
    assert_eq!(frames.len(), 1);
    assert_eq!(
        frames[0]["params"]["update"]["sessionUpdate"],
        json!("usage_update")
    );
    assert_eq!(frames[0]["params"]["update"]["used"], json!(3_000));
    assert_eq!(frames[0]["params"]["update"]["size"], json!(200_000));
    // The CLI's own percentage rides the extension namespace — it is not
    // derivable from used/size (usable-window buffer).
    assert_eq!(
        frames[0]["params"]["update"]["_meta"]["_mainframe.dev"]["percentage"],
        json!(1.5)
    );
}

/// Each `_mainframe.dev/*` notification reaches only a connection that opted
/// into it; a plain ACP client on the same session gets none of them.
#[tokio::test]
async fn only_an_opted_in_connection_receives_mainframe_notifications() {
    let hub = hub();
    let (_plain_id, plain, mut plain_rx) = hub.register("mock-cli".to_string());
    let (_opted_id, opted_in, mut opted_rx) = hub.register("mock-cli".to_string());
    opted_in.mark_notifications_opted_in();
    hub.attach(&plain, "chat-1");
    hub.attach(&opted_in, "chat-1");

    let chat_id = || "chat-1".to_string();
    for event in [
        ChatSurfaceEvent::Retry {
            chat_id: chat_id(),
            attempt: 1,
            reason: None,
        },
        ChatSurfaceEvent::QueueChanged {
            chat_id: chat_id(),
            refs: Vec::new(),
        },
        ChatSurfaceEvent::Resync { chat_id: chat_id() },
        ChatSurfaceEvent::TranscriptCleared { chat_id: chat_id() },
    ] {
        hub.on_chat_surface_event(event);
    }

    let methods = |frames: Vec<Value>| -> Vec<String> {
        frames
            .iter()
            .filter_map(|frame| frame["method"].as_str().map(str::to_string))
            .collect()
    };
    assert_eq!(methods(drain(&mut plain_rx)), Vec::<String>::new());
    assert_eq!(
        methods(drain(&mut opted_rx)),
        [
            "_mainframe.dev/retry_status",
            "_mainframe.dev/queue_state",
            "_mainframe.dev/resync",
            "_mainframe.dev/transcript_cleared",
        ]
    );
}
