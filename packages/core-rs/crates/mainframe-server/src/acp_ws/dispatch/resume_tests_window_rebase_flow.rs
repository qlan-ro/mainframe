//! The desktop's turn-count window from adapter pages, through the full load,
//! a page before the floor, sparse and full deltas, and a trim.
use super::*;

#[tokio::test]
async fn a_first_window_from_pages_keeps_its_stream_once_the_full_history_loads() {
    let (ctx, chat_id, _directory) = context().await;
    let (_id, connection, mut rx) = ctx.chat.facade_hub.register("claude".into());
    connection.mark_negotiated();
    connection.mark_windowed_history_opted_in();
    let ports = Arc::new(ManagerPorts::new(Some(Arc::clone(&ctx.chat.chat_manager))));

    start_resume(window_request(&chat_id), &ctx, &connection, ports);
    let mut frames = drain(&mut rx).await;
    while !ctx.chat.chat_manager.is_chat_loaded(&chat_id) {
        tokio::task::yield_now().await;
    }
    frames.extend(drain(&mut rx).await);

    // The first reply, its creates and its one completion marker.
    let reply = frames.iter().find(|frame| frame["id"] == json!(1)).unwrap();
    let result = &reply["result"];
    assert_eq!(
        result["_meta"]["_mainframe.dev"]["history"]["hasMore"],
        json!(true)
    );
    let floor = floor_of(result);
    let marker = frames
        .iter()
        .position(|frame| frame["method"] == json!("_mainframe.dev/replay_complete"))
        .expect("the replay closes");
    assert_eq!(
        frames
            .iter()
            .filter(|frame| frame["method"] == json!("_mainframe.dev/replay_complete"))
            .count(),
        1
    );
    assert!(frames[marker]["params"].get("aborted").is_none());
    let replay = named(&frames[..marker]);
    assert_eq!(
        replay.len(),
        result["_meta"]["_mainframe.dev"]["itemCount"]
            .as_u64()
            .unwrap() as usize,
        "one create per counted item"
    );

    // The window shows the whole history's tail from its floor, in order.
    let messages = snapshot(&ctx, &chat_id).await;
    assert!(messages.len() > 7 * PAGE, "the whole history loaded");
    assert_eq!(replay, tail_ids(&messages, &floor));
    assert!(
        !replay.iter().any(|id| id == "d1"),
        "the card sits before the window"
    );

    // Behind it, only the re-stamp: the result gains its card's link.
    assert_eq!(result_links(&frames), vec![Value::Null, json!(["d1"])]);
    assert_eq!(resyncs(&frames), 0);

    // A sparse delta revises the newest reply and nothing else.
    let mut revised = messages.clone();
    let last = messages.len() - 1;
    revised[last] = retexted(&messages[last], "the end, revised");
    let hub = &ctx.chat.facade_hub;
    hub.on_chat_surface_event(revision(&chat_id, false, revised.clone(), &[last]));
    let sparse = drain(&mut rx).await;
    assert_eq!(resyncs(&sparse), 0);
    let newest: Vec<String> = mainframe_acp::encoder::encode_containers(&revised, None)[last]
        .iter()
        .map(|item| item.id().to_owned())
        .collect();
    assert_eq!(named(&sparse), newest);

    // The next full delta carries the whole history's ordinals: it lines up
    // with the held window and resends nothing.
    hub.on_chat_surface_event(revision(&chat_id, true, revised.clone(), &[]));
    let full = drain(&mut rx).await;
    assert_eq!(resyncs(&full), 0, "{full:?}");
    assert!(named(&full).is_empty(), "{full:?}");

    // A page before the floor lands at those ordinals too.
    let (page, page_frames) = call(
        &ctx,
        &connection,
        &mut rx,
        "_mainframe.dev/history_page",
        json!({"sessionId": chat_id, "before": floor, "turns": 4}),
    )
    .await;
    let page = &page["result"];
    assert!(page.get("stale").is_none_or(Value::is_null), "{page}");
    let page_floor = floor_of(page);
    assert_ne!(page_floor, floor);
    assert_eq!(resyncs(&page_frames), 0);

    // A full delta that appends a message creates only that message.
    let mut grown = revised.clone();
    grown.push(retexted(&revised[last - 1], "a new prompt"));
    let grown_value = {
        let mut value = serde_json::to_value(&grown[last + 1]).unwrap();
        value["id"] = json!("m-new");
        value
    };
    grown[last + 1] = serde_json::from_value(grown_value).unwrap();
    hub.on_chat_surface_event(revision(&chat_id, true, grown.clone(), &[]));
    let full = drain(&mut rx).await;
    assert_eq!(resyncs(&full), 0, "{full:?}");
    let created = named(&full);
    assert!(
        !created.is_empty() && created.iter().all(|id| id.contains("m-new")),
        "only the new message: {created:?}"
    );

    // The held ids kept their order: the window trims back to its first floor.
    let (trim, _) = call(
        &ctx,
        &connection,
        &mut rx,
        "_mainframe.dev/history_trim",
        json!({"sessionId": chat_id, "floorItemId": floor}),
    )
    .await;
    assert!(
        trim["result"].get("stale").is_none_or(Value::is_null),
        "{trim}"
    );
    assert_eq!(floor_of(&trim["result"]), floor);
    ctx.chat.chat_manager.dispose();
}
