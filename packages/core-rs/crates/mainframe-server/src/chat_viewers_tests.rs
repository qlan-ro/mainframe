//! Who views a chat, and how registering or ending a view moves the idle
//! display release's clock.

use super::*;
use crate::websocket::ClientHandle;

fn viewers() -> (DaemonChatViewers, Arc<FacadeHub>, WsClients) {
    let hub = Arc::new(FacadeHub::new(0));
    let clients: WsClients = Arc::new(dashmap::DashMap::new());
    (
        DaemonChatViewers::new(hub.clone(), clients.clone()),
        hub,
        clients,
    )
}

#[test]
fn a_facade_session_or_a_socket_subscription_views_a_chat() {
    let (viewers, hub, clients) = viewers();
    assert!(!viewers.is_viewed("viewers-chat"));

    let (_id, connection, _rx) = hub.register("mobile".to_string());
    hub.attach(&connection, "viewers-chat");
    assert!(viewers.is_viewed("viewers-chat"), "a facade session");
    connection.forget_chat("viewers-chat");
    assert!(!viewers.is_viewed("viewers-chat"));

    let (tx, _rx) = tokio::sync::mpsc::unbounded_channel();
    clients.insert(
        "client".to_string(),
        ClientHandle {
            tx,
            subscriptions: Arc::new(Mutex::new(HashSet::from(["viewers-chat".to_string()]))),
        },
    );
    assert!(viewers.is_viewed("viewers-chat"), "a socket subscription");
    assert!(!viewers.is_viewed("viewers-other"));
}

pub(crate) async fn chat_with_a_cell(ctx: &AppCtx) -> String {
    let project = ctx
        .core
        .db
        .call(|db| db.projects.create("/workspace", None))
        .await
        .unwrap();
    ctx.chat
        .chat_manager
        .create_chat(mainframe_types::chat::NewChat {
            project_id: project.id,
            adapter_id: "claude".into(),
            ..Default::default()
        })
        .await
        .unwrap()
        .id
}

/// A view that starts and ends between two scans still counts as use.
#[tokio::test]
async fn subscribing_detaching_and_closing_restart_the_idle_clock() {
    let ctx = AppCtx::test_ctx();
    let chat_id = chat_with_a_cell(&ctx).await;
    let manager = ctx.chat.chat_manager.clone();
    let restarts = |what: &str, act: &dyn Fn()| {
        manager.set_last_used_at_for_test(&chat_id, 1);
        act();
        assert!(
            manager.last_used_at(&chat_id).unwrap() > 1,
            "{what} restarts the idle clock"
        );
    };
    let subscriptions = Mutex::new(HashSet::new());

    restarts("a socket subscription", &|| {
        subscribe(&ctx, &subscriptions, &chat_id)
    });
    restarts("a socket unsubscription", &|| {
        unsubscribe(&ctx, &subscriptions, &chat_id);
    });
    restarts("a closed socket", &|| {
        let (tx, _rx) = tokio::sync::mpsc::unbounded_channel();
        ctx.infra.ws_clients.insert(
            "client".to_string(),
            ClientHandle {
                tx,
                subscriptions: Arc::new(Mutex::new(HashSet::from([chat_id.clone()]))),
            },
        );
        forget_client(&ctx, "client");
    });
    restarts("a closed facade connection", &|| {
        let (client_id, connection, _rx) = ctx.chat.facade_hub.register("claude".to_string());
        ctx.chat.facade_hub.attach(&connection, &chat_id);
        close_facade(&ctx, &client_id, &connection);
    });
    assert!(!ctx.chat.facade_hub.is_viewing(&chat_id));
}

/// Starts `register` on its own thread while `hold` keeps the lock its publish
/// needs, and asserts the chat was touched before the thread reached that
/// lock: the release's last viewer check runs under the lock the touch takes,
/// so a viewer stalled at its publish has already moved the chat's activity.
fn touches_before_publishing<G>(
    ctx: &AppCtx,
    chat_id: &str,
    what: &str,
    hold: impl FnOnce() -> G,
    register: impl FnOnce() + Send,
) {
    let manager = &ctx.chat.chat_manager;
    manager.set_last_used_at_for_test(chat_id, 1);
    std::thread::scope(|scope| {
        let held = hold();
        let registering = scope.spawn(register);
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(10);
        while manager.last_used_at(chat_id) == Some(1) {
            assert!(
                std::time::Instant::now() < deadline,
                "{what} publishes before it touches the chat"
            );
            std::thread::yield_now();
        }
        drop(held);
        registering.join().unwrap();
    });
}

#[tokio::test]
async fn every_registration_touches_the_chat_before_it_publishes_the_viewer() {
    let ctx = AppCtx::test_ctx();
    let chat_id = chat_with_a_cell(&ctx).await;
    let subscriptions = Mutex::new(HashSet::new());
    touches_before_publishing(
        &ctx,
        &chat_id,
        "a socket subscription",
        || subscriptions.lock().unwrap(),
        || subscribe(&ctx, &subscriptions, &chat_id),
    );
    assert!(subscriptions.lock().unwrap().contains(&chat_id));

    let (_id, connection, _rx) = ctx.chat.facade_hub.register("claude".to_string());
    touches_before_publishing(
        &ctx,
        &chat_id,
        "a facade attach",
        || connection.hold_sessions_for_test(),
        || attach_facade(&ctx, &connection, &chat_id),
    );
    assert!(connection.is_attached(&chat_id));

    let (_id, resuming, _rx) = ctx.chat.facade_hub.register("claude".to_string());
    touches_before_publishing(
        &ctx,
        &chat_id,
        "a facade resume",
        || resuming.hold_sessions_for_test(),
        || {
            begin_facade_resume(&ctx, &resuming, &chat_id);
        },
    );
    assert!(resuming.is_attached(&chat_id));
}
