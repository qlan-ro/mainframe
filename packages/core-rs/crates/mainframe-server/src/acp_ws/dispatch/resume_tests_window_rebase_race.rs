//! A page request that races the full load, and a window whose tail the full
//! history does not hold.
use super::*;

/// Seeds `connection` the way a first window from adapter pages does, then
/// loads the history in full without the re-stamp that follows a resume:
/// the state a page request racing that load meets. `tamper` edits the
/// window's containers first.
async fn partial_attach(
    ctx: &Arc<AppCtx>,
    chat_id: &str,
    connection: &crate::acp_ws::facade_conn::FacadeConnection,
    tamper: impl FnOnce(&mut Vec<Vec<mainframe_acp::EncodedItem>>),
) -> String {
    let manager = &ctx.chat.chat_manager;
    let hub = &ctx.chat.facade_hub;
    let options = resume_options(connection);
    let (response, mut replay) = hub
        .adapter_window_resume(manager, &window_request(chat_id), options, None)
        .await
        .expect("the window comes from pages");
    assert!(replay.partial_list);
    manager.load_chat(chat_id).await;
    tamper(&mut replay.containers);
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
    let mainframe_types::acp::jsonrpc::JsonRpcOutcome::Result { result } = &response.outcome else {
        panic!("a result");
    };
    floor_of(result)
}

#[tokio::test]
async fn a_page_that_races_the_full_load_rebases_before_it_is_prepended() {
    let (ctx, chat_id, _directory) = context().await;
    let (_id, connection, mut rx) = ctx.chat.facade_hub.register("claude".into());
    connection.mark_negotiated();
    connection.mark_windowed_history_opted_in();
    let floor = partial_attach(&ctx, &chat_id, &connection, |_| {}).await;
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
    let (_id, connection, mut rx) = ctx.chat.facade_hub.register("claude".into());
    connection.mark_negotiated();
    connection.mark_windowed_history_opted_in();
    // The pages ended with a reply the whole history does not hold.
    partial_attach(&ctx, &chat_id, &connection, |containers| {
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
