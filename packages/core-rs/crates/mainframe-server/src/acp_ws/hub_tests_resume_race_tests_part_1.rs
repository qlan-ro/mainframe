use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::json;

use super::*;

#[tokio::test]
async fn reset_session_seeds_replayed_state_so_live_updates_continue_as_deltas() {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".to_string());

    let items = mainframe_acp::encoder::encode_containers(&[display_message("m1", "Hello")], None);
    hub.begin_resume(&conn, "chat-1");
    hub.reset_session(&conn, "chat-1", seed(&items, &reply(1)), |c| {
        c.send_update(
            "chat-1",
            mainframe_types::acp::update::SessionUpdate::StateUpdate(
                mainframe_types::acp::update::SessionState::Running(Default::default()),
            ),
        );
    });

    // The replay closure's frame, then the reply, both inside the reset.
    let frames = drain(&mut rx);
    assert_eq!(frames.len(), 2, "{frames:?}");
    assert_eq!(frames[1]["id"], json!(1));
    assert!(
        conn.is_active("chat-1"),
        "the reply makes the session active"
    );

    // A live revision after the seed emits only the suffix.
    hub.on_chat_surface_event(revision("chat-1", "Hello world"));
    let frames = drain(&mut rx);
    assert_eq!(frames.len(), 1);
    assert_eq!(
        frames[0]["params"]["update"]["sessionUpdate"],
        json!("agent_message_chunk")
    );
    assert_eq!(
        frames[0]["params"]["update"]["content"]["text"],
        json!(" world")
    );
}

#[tokio::test]
async fn a_revision_after_a_resume_deltas_against_the_replay() {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".to_string());

    // First resume: seeds "Hel".
    let partial = mainframe_acp::encoder::encode_containers(&[display_message("m1", "Hel")], None);
    hub.begin_resume(&conn, "chat-1");
    hub.reset_session(&conn, "chat-1", seed(&partial, &reply(1)), |_c| {});
    drain(&mut rx);

    // A reconnect resumes again, this time at "Hello" — the seeded state
    // must be replaced wholesale, not merged with the stale "Hel" state.
    let full = mainframe_acp::encoder::encode_containers(&[display_message("m1", "Hello")], None);
    hub.begin_resume(&conn, "chat-1");
    hub.reset_session(&conn, "chat-1", seed(&full, &reply(2)), |c| {
        c.send_update(
            "chat-1",
            mainframe_types::acp::update::SessionUpdate::AgentMessage(
                mainframe_types::acp::update::MessageUpsert {
                    message_id: "m1".to_string(),
                    content: Some(Some(vec![
                        mainframe_types::acp::content::ContentBlock::Text {
                            text: "Hello".to_string(),
                            meta: None,
                        },
                    ])),
                    meta: None,
                },
            ),
        );
    });
    assert_eq!(drain(&mut rx).len(), 2, "one replay upsert + the reply");

    // A revision carrying exactly what the resume just delivered must not
    // re-send it — the seeded state already matches.
    hub.on_chat_surface_event(revision("chat-1", "Hello"));
    assert!(
        drain(&mut rx).is_empty(),
        "no update: the resume already delivered this content"
    );
}

/// The client dropped the session (a `_mainframe.dev/session_detach`, or the
/// chat ended) while the resume's snapshot await was still in flight. The
/// completing resume must not resurrect the attachment — the daemon would
/// then encode and push that chat's updates to a connection whose listeners
/// are gone — but the request still settles, with `-32002`.
#[tokio::test]
async fn a_detach_during_the_snapshot_await_is_not_undone_by_the_resume() {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".to_string());

    hub.begin_resume(&conn, "chat-1");
    conn.forget_chat("chat-1");

    let replayed = AtomicBool::new(false);
    let items = mainframe_acp::encoder::encode_containers(&[display_message("m1", "Hello")], None);
    hub.reset_session(&conn, "chat-1", seed(&items, &reply(9)), |_c| {
        replayed.store(true, Ordering::SeqCst);
    });

    assert!(
        !conn.is_attached("chat-1"),
        "a session the client dropped must stay dropped"
    );
    assert!(
        !replayed.load(Ordering::SeqCst),
        "no replay for a session nobody is listening to"
    );
    let frames = drain(&mut rx);
    assert_eq!(frames.len(), 1, "only the refusal: {frames:?}");
    assert_eq!(frames[0]["id"], json!(9));
    assert_eq!(frames[0]["error"]["code"], json!(-32002));
    assert_eq!(frames[0]["error"]["data"]["sessionId"], json!("chat-1"));
    assert!(!conn.is_active("chat-1"));

    // And the fan-out stays silent, as it would for any unattached chat.
    hub.on_chat_surface_event(revision("chat-1", "Hello world"));
    assert!(drain(&mut rx).is_empty());
}

/// The full resume order is the replay (item creates ending with the turn
/// state), the reply, the after-reply frames, then whatever the
/// `AwaitingSeed` window buffered — the catch-up never overtakes the reply.
#[tokio::test]
async fn the_reply_follows_the_replay_and_precedes_the_follow_up_and_catch_up() {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".to_string());

    // Buffered while the snapshot is in flight.
    hub.begin_resume(&conn, "chat-1");
    hub.on_chat_surface_event(revision("chat-1", "Hello!"));
    assert!(drain(&mut rx).is_empty());

    let items = mainframe_acp::encoder::encode_containers(&[display_message("m1", "Hello")], None);
    let reply = reply(1);
    let mut seed = seed(&items, &reply);
    seed.after_reply = Some(Box::new(|c| {
        c.send_json(&mainframe_acp::queue_state_notification(
            "chat-1",
            Vec::new(),
        ));
    }));
    hub.reset_session(&conn, "chat-1", seed, |c| {
        c.send_update(
            "chat-1",
            mainframe_types::acp::update::SessionUpdate::AgentMessage(
                mainframe_types::acp::update::MessageUpsert {
                    message_id: "m1".to_string(),
                    content: Some(Some(vec![
                        mainframe_types::acp::content::ContentBlock::Text {
                            text: "Hello".to_string(),
                            meta: None,
                        },
                    ])),
                    meta: None,
                },
            ),
        );
        c.send_update(
            "chat-1",
            mainframe_types::acp::update::SessionUpdate::StateUpdate(
                mainframe_types::acp::update::SessionState::Idle(
                    mainframe_types::acp::update::IdleStateUpdate {
                        stop_reason: None,
                        ..mainframe_types::acp::update::IdleStateUpdate::default()
                    },
                ),
            ),
        );
    });

    let frames = drain(&mut rx);
    assert_eq!(frames.len(), 5, "{frames:?}");
    assert_eq!(
        frames[0]["params"]["update"]["sessionUpdate"],
        json!("agent_message"),
        "item create"
    );
    assert_eq!(
        frames[1]["params"]["update"]["sessionUpdate"],
        json!("state_update"),
        "the replay's trailing turn state"
    );
    assert_eq!(frames[2]["id"], json!(1), "reply");
    assert_eq!(frames[3]["method"], json!("_mainframe.dev/queue_state"));
    assert_eq!(
        frames[4]["params"]["update"]["sessionUpdate"],
        json!("agent_message_chunk"),
        "the buffered revision's catch-up frame, behind the reply"
    );
}

/// The reply follows the replay, so the flag the resume failure path reads
/// is still unset while the replay runs: a panic in there leaves the request
/// unanswered, and the failure path must answer it.
#[tokio::test]
async fn the_reply_is_marked_sent_only_after_the_replay_runs() {
    let hub = hub();
    let (_id, conn, _rx) = hub.register("mock-cli".to_string());

    let replied = Arc::new(AtomicBool::new(false));
    let seen_by_the_replay = AtomicBool::new(false);
    let items = mainframe_acp::encoder::encode_containers(&[display_message("m1", "Hello")], None);
    hub.begin_resume(&conn, "chat-1");
    hub.reset_session(
        &conn,
        "chat-1",
        seed_with_flag(&items, &reply(1), Arc::clone(&replied)),
        |_c| seen_by_the_replay.store(replied.load(Ordering::SeqCst), Ordering::SeqCst),
    );

    assert!(
        !seen_by_the_replay.load(Ordering::SeqCst),
        "the reply leaves after the replay, so the flag follows the same order"
    );
    assert!(replied.load(Ordering::SeqCst), "the reply went out");
}

/// The slot-gone arm answers too — the client's promise settles even when
/// its own detach won the race — so it owes the same flag.
#[tokio::test]
async fn a_reply_to_a_dropped_session_is_marked_sent_too() {
    let hub = hub();
    let (_id, conn, _rx) = hub.register("mock-cli".to_string());

    let replied = Arc::new(AtomicBool::new(false));
    let items = mainframe_acp::encoder::encode_containers(&[display_message("m1", "Hello")], None);
    hub.reset_session(
        &conn,
        "chat-1",
        seed_with_flag(&items, &reply(9), Arc::clone(&replied)),
        |_c| {},
    );

    assert!(replied.load(Ordering::SeqCst), "the reply went out");
}
