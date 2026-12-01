//! The desktop's turn-count window from adapter pages, through the full load,
//! a page before the floor, sparse and full deltas, and a trim.
use super::*;
use crate::acp_ws::facade_conn::FacadeConnection;

const DEADLINE: std::time::Duration = std::time::Duration::from_secs(10);

/// The full load's re-stamp: the task result gains its card's link.
fn is_restamp(frame: &Value) -> bool {
    result_links(std::slice::from_ref(frame)) == vec![json!(["d1"])]
}

/// Frames up to and including the first `done` accepts; panics past the deadline.
async fn frames_until(rx: &mut Rx, done: impl Fn(&Value) -> bool) -> Vec<Value> {
    let deadline = tokio::time::Instant::now() + DEADLINE;
    let mut frames = Vec::new();
    loop {
        let text = tokio::time::timeout_at(deadline, rx.recv())
            .await
            .expect("the expected frame before the deadline")
            .expect("the connection channel stays open");
        let frame: Value = serde_json::from_str(&text).expect("a JSON frame");
        let found = done(&frame);
        frames.push(frame);
        if found {
            return frames;
        }
    }
}

/// Every frame the desktop's first resume sends, through the full load's
/// re-stamp and whatever follows it.
async fn first_window(
    ctx: &Arc<AppCtx>,
    chat_id: &str,
    connection: &Arc<FacadeConnection>,
    rx: &mut Rx,
) -> Vec<Value> {
    let ports = Arc::new(ManagerPorts::new(Some(Arc::clone(&ctx.chat.chat_manager))));
    start_resume(window_request(chat_id), ctx, connection, ports);
    let mut frames = frames_until(rx, is_restamp).await;
    frames.extend(drain(rx).await);
    frames
}

/// The first reply, its creates and its one completion marker, showing the
/// whole history's tail from its floor; behind it only the re-stamp. Returns
/// the floor.
async fn check_first_window(ctx: &AppCtx, chat_id: &str, frames: &[Value]) -> String {
    let reply = frames.iter().find(|frame| frame["id"] == json!(1)).unwrap();
    let meta = &reply["result"]["_meta"]["_mainframe.dev"];
    assert_eq!(meta["history"]["hasMore"], json!(true));
    let floor = floor_of(&reply["result"]);
    let completes = |frame: &&Value| frame["method"] == json!("_mainframe.dev/replay_complete");
    assert_eq!(frames.iter().filter(completes).count(), 1);
    let marker = frames.iter().position(|frame| completes(&frame)).unwrap();
    assert!(frames[marker]["params"].get("aborted").is_none());
    let replay = named(&frames[..marker]);
    let count = meta["itemCount"].as_u64().unwrap() as usize;
    assert_eq!(replay.len(), count, "one create per counted item");

    let messages = snapshot(ctx, chat_id).await;
    assert!(messages.len() > 7 * PAGE, "the whole history loaded");
    assert_eq!(replay, tail_ids(&messages, &floor));
    assert!(
        !replay.iter().any(|id| id == "d1"),
        "the card sits before the window"
    );
    assert_eq!(result_links(frames), vec![Value::Null, json!(["d1"])]);
    assert_eq!(resyncs(frames), 0);
    floor
}

/// A sparse delta revises the newest reply and nothing else; the next full
/// delta carries the whole history's ordinals and resends nothing. Returns
/// the revised history.
async fn check_deltas(ctx: &AppCtx, chat_id: &str, rx: &mut Rx) -> Vec<DisplayMessage> {
    let messages = snapshot(ctx, chat_id).await;
    let mut revised = messages.clone();
    let last = messages.len() - 1;
    revised[last] = retexted(&messages[last], "the end, revised");
    let hub = &ctx.chat.facade_hub;
    hub.on_chat_surface_event(revision(chat_id, false, revised.clone(), &[last]));
    let sparse = drain(rx).await;
    assert_eq!(resyncs(&sparse), 0);
    let newest: Vec<String> = mainframe_acp::encoder::encode_containers(&revised, None)[last]
        .iter()
        .map(|item| item.id().to_owned())
        .collect();
    assert_eq!(named(&sparse), newest);

    hub.on_chat_surface_event(revision(chat_id, true, revised.clone(), &[]));
    let full = drain(rx).await;
    assert_eq!(resyncs(&full), 0, "{full:?}");
    assert!(named(&full).is_empty(), "{full:?}");
    revised
}

#[tokio::test]
async fn a_first_window_from_pages_keeps_its_stream_once_the_full_history_loads() {
    let (ctx, chat_id, _directory) = context().await;
    let (connection, mut rx) = connect(&ctx);
    let frames = first_window(&ctx, &chat_id, &connection, &mut rx).await;
    let floor = check_first_window(&ctx, &chat_id, &frames).await;
    let revised = check_deltas(&ctx, &chat_id, &mut rx).await;

    // A page before the floor lands at the whole history's ordinals too.
    let params = json!({"sessionId": chat_id, "before": floor, "turns": 4});
    let (page, page_frames) = call(
        &ctx,
        &connection,
        &mut rx,
        "_mainframe.dev/history_page",
        params,
    )
    .await;
    let page = &page["result"];
    assert!(page.get("stale").is_none_or(Value::is_null), "{page}");
    assert_ne!(floor_of(page), floor);
    assert_eq!(resyncs(&page_frames), 0);

    // A full delta that appends a message creates only that message.
    let mut grown = revised.clone();
    grown.push(appended(&revised, "m-new"));
    let hub = &ctx.chat.facade_hub;
    hub.on_chat_surface_event(revision(&chat_id, true, grown, &[]));
    let full = drain(&mut rx).await;
    assert_eq!(resyncs(&full), 0, "{full:?}");
    let created = named(&full);
    assert!(
        !created.is_empty() && created.iter().all(|id| id.contains("m-new")),
        "only the new message: {created:?}"
    );

    // The held ids kept their order: the window trims back to its first floor.
    let params = json!({"sessionId": chat_id, "floorItemId": floor});
    let (trim, _) = call(
        &ctx,
        &connection,
        &mut rx,
        "_mainframe.dev/history_trim",
        params,
    )
    .await;
    let trim = &trim["result"];
    assert!(trim.get("stale").is_none_or(Value::is_null), "{trim}");
    assert_eq!(floor_of(trim), floor);
    ctx.chat.chat_manager.dispose();
}
