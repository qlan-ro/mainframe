//! A page request that races the full load or a live reply, and a window
//! whose tail the full history does not hold.
use super::*;
use crate::acp_ws::facade_conn::FacadeConnection;
use crate::acp_ws::hub::PageRebase;
use mainframe_types::acp::extensions::HistoryPageParams;

/// Seeds each of `connections` the way a first window from adapter pages
/// does, then loads the history in full without the re-stamp that follows a
/// resume: the state a page request racing that load meets. `tamper` edits
/// the window's containers first.
async fn partial_attach(
    ctx: &Arc<AppCtx>,
    chat_id: &str,
    connections: &[&FacadeConnection],
    tamper: impl FnOnce(&mut Vec<Vec<mainframe_acp::EncodedItem>>),
) -> String {
    let manager = &ctx.chat.chat_manager;
    let hub = &ctx.chat.facade_hub;
    let options = resume_options(connections[0]);
    let (response, mut replay) = hub
        .adapter_window_resume(manager, &window_request(chat_id), options, None)
        .await
        .expect("the window comes from pages");
    assert!(replay.partial_list);
    manager.load_chat(chat_id).await;
    tamper(&mut replay.containers);
    for connection in connections {
        hub.begin_resume(connection, chat_id);
        let seed = crate::acp_ws::hub::ResumeSeed {
            containers: &replay.containers,
            reply: &response,
            replied: Arc::default(),
            completed: Arc::default(),
            redelivered_gate: None,
            preview_ids: &replay.preview_ids,
            subagent_preview: false,
            partial_list: replay.partial_list,
        };
        hub.reset_session(connection, chat_id, seed, |_| {});
    }
    let mainframe_types::acp::jsonrpc::JsonRpcOutcome::Result { result } = &response.outcome else {
        panic!("a result");
    };
    floor_of(result)
}

#[tokio::test]
async fn a_page_that_races_the_full_load_rebases_before_it_is_prepended() {
    let (ctx, chat_id, _directory) = context().await;
    let (connection, mut rx) = connect(&ctx);
    let floor = partial_attach(&ctx, &chat_id, &[&connection], |_| {}).await;
    drain(&mut rx).await;

    let (page, frames) = call(
        &ctx,
        &connection,
        &mut rx,
        "_mainframe.dev/history_page",
        json!({"sessionId": chat_id, "before": floor, "turns": 4}),
    )
    .await;
    assert!(
        page["result"].get("stale").is_none_or(Value::is_null),
        "{page}"
    );
    assert_eq!(resyncs(&frames), 0);

    // The re-stamp that follows finds the stream already rebased.
    let manager = &ctx.chat.chat_manager;
    ctx.chat.facade_hub.restamp_window(manager, &chat_id).await;
    let restamp = drain(&mut rx).await;
    assert_eq!(resyncs(&restamp), 0);
    assert_eq!(result_links(&restamp), vec![json!(["d1"])]);

    // Held ids sit at the whole history's ordinals: an unchanged full delta
    // resends nothing, and the window trims back to its first floor.
    let messages = snapshot(&ctx, &chat_id).await;
    let hub = &ctx.chat.facade_hub;
    hub.on_chat_surface_event(revision(&chat_id, true, messages, &[]));
    let full = drain(&mut rx).await;
    assert_eq!(resyncs(&full), 0);
    assert!(named(&full).is_empty(), "{full:?}");
    let (trim, _) = call(
        &ctx,
        &connection,
        &mut rx,
        "_mainframe.dev/history_trim",
        json!({"sessionId": chat_id, "floorItemId": floor}),
    )
    .await;
    assert_eq!(floor_of(&trim["result"]), floor, "{trim}");
    manager.dispose();
}

#[tokio::test]
async fn a_window_whose_tail_diverged_from_the_full_history_resyncs() {
    let (ctx, chat_id, _directory) = context().await;
    let (connection, mut rx) = connect(&ctx);
    // The pages ended with a reply the whole history does not hold.
    partial_attach(&ctx, &chat_id, &[&connection], |containers| {
        let newest = containers.last_mut().unwrap();
        let mut value = serde_json::to_value(&newest[0]).unwrap();
        // Externally tagged: the item's fields sit under its kind.
        let fields = value.as_object_mut().unwrap().values_mut().next().unwrap();
        fields["id"] = json!("a-reply-the-history-lost");
        newest[0] = serde_json::from_value(value).unwrap();
    })
    .await;
    drain(&mut rx).await;

    let manager = &ctx.chat.chat_manager;
    ctx.chat.facade_hub.restamp_window(manager, &chat_id).await;
    let frames = drain(&mut rx).await;
    assert_eq!(resyncs(&frames), 1, "{frames:?}");
    manager.dispose();
}

/// The page's own reading of `messages`: a page before `floor`, and the tail
/// its stream is rebased onto, with the ordinals the read left `unemitted`.
fn page_from(
    messages: &[DisplayMessage],
    chat_id: &str,
    floor: &str,
    unemitted: &[usize],
) -> (
    mainframe_acp::history_page::PreparedPage,
    Option<PageRebase>,
) {
    let params = HistoryPageParams {
        session_id: chat_id.into(),
        before: floor.into(),
        containers: None,
        items: None,
        turns: Some(4),
        until_item_id: None,
    };
    let page = mainframe_acp::history_page::prepare(messages, &params, Default::default());
    let rebase = mainframe_acp::history_window::tail_from(messages, floor).map(|tail| PageRebase {
        tail,
        unemitted: unemitted.iter().copied().collect(),
    });
    (page, rebase)
}

/// A live reply appends a container while one connection's page request is
/// in flight. That page's snapshot already holds the container, while its
/// connection still buffers the revision delivering it; another connection
/// gets the revision directly. Both keep streaming, and the re-stamp that
/// follows the full load finds both rebased.
#[tokio::test]
async fn a_reply_appended_during_a_page_request_maps_on_both_connections() {
    let (ctx, chat_id, _directory) = context().await;
    let (paging, mut paging_rx) = connect(&ctx);
    let (live, mut live_rx) = connect(&ctx);
    let floor = partial_attach(&ctx, &chat_id, &[&paging, &live], |_| {}).await;
    drain(&mut paging_rx).await;
    drain(&mut live_rx).await;
    let hub = &ctx.chat.facade_hub;
    let stream = hub.begin_history_page(&paging, &chat_id, &floor).unwrap();

    let mut grown = snapshot(&ctx, &chat_id).await;
    grown.push(appended(&grown, "m-new"));
    let last = grown.len() - 1;
    hub.on_chat_surface_event(revision(&chat_id, false, grown.clone(), &[last]));
    // The throttle holds the second update of the burst until its tick.
    hub.flush_connection(&live);
    let direct = drain(&mut live_rx).await;
    assert_eq!(resyncs(&direct), 0, "{direct:?}");
    assert!(
        named(&direct).iter().any(|id| id.contains("m-new")),
        "{direct:?}"
    );

    let (page, rebase) = page_from(&grown, &chat_id, &floor, &[]);
    hub.finish_history_page(
        &paging,
        &chat_id,
        Some(RequestId::Number(9)),
        stream,
        rebase,
        page,
    );
    hub.flush_connection(&paging);
    let frames = drain(&mut paging_rx).await;
    assert_eq!(resyncs(&frames), 0, "{frames:?}");
    let reply = frames.iter().find(|frame| frame["id"] == json!(9)).unwrap();
    assert!(
        reply["result"].get("stale").is_none_or(Value::is_null),
        "{reply}"
    );
    assert!(
        named(&frames).iter().any(|id| id.contains("m-new")),
        "{frames:?}"
    );

    ctx.chat
        .facade_hub
        .restamp_window(&ctx.chat.chat_manager, &chat_id)
        .await;
    assert_eq!(resyncs(&drain(&mut paging_rx).await), 0);
    assert_eq!(resyncs(&drain(&mut live_rx).await), 0);
    ctx.chat.chat_manager.dispose();
}

/// A live reply appends a container, and a page request reads it after the
/// append but before the reply's emission reaches the hub: the read leaves it
/// unemitted in the cache. The page lands first, and the emission that follows
/// delivers the container to the rebased stream.
#[tokio::test]
async fn a_reply_a_page_read_before_its_emission_maps_once_emitted() {
    let (ctx, chat_id, _directory) = context().await;
    let (paging, mut rx) = connect(&ctx);
    let floor = partial_attach(&ctx, &chat_id, &[&paging], |_| {}).await;
    drain(&mut rx).await;
    let hub = &ctx.chat.facade_hub;
    let stream = hub.begin_history_page(&paging, &chat_id, &floor).unwrap();

    let mut grown = snapshot(&ctx, &chat_id).await;
    grown.push(appended(&grown, "m-new"));
    let last = grown.len() - 1;
    let (page, rebase) = page_from(&grown, &chat_id, &floor, &[last]);
    let id = Some(RequestId::Number(9));
    hub.finish_history_page(&paging, &chat_id, id, stream, rebase, page);
    hub.flush_connection(&paging);
    let landed = drain(&mut rx).await;
    assert_eq!(resyncs(&landed), 0, "{landed:?}");
    let reply = landed.iter().find(|frame| frame["id"] == json!(9)).unwrap();
    assert!(
        reply["result"].get("stale").is_none_or(Value::is_null),
        "{reply}"
    );

    hub.on_chat_surface_event(revision(&chat_id, false, grown, &[last]));
    hub.flush_connection(&paging);
    let emitted = drain(&mut rx).await;
    assert_eq!(resyncs(&emitted), 0, "{emitted:?}");
    assert!(
        named(&emitted).iter().any(|id| id.contains("m-new")),
        "{emitted:?}"
    );
    ctx.chat.chat_manager.dispose();
}
