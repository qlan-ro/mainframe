use super::*;
use crate::test_support::{FakePort, announce, service_with};

/// Nothing announces a Stop that had no turn to end, so a flag it left behind
/// would refuse every mutating call of the chat's next turn.
#[tokio::test]
async fn stopping_an_idle_chat_does_not_refuse_its_next_turn() {
    let port = FakePort::new();
    port.add_chat("caller");
    let (svc, ctx) = service_with(port.clone(), "caller");
    svc.cascade_stop("caller", None).await;
    port.update("caller", |c| c.working = true);
    announce(&svc, "caller").await;
    let next_turn = crate::test_support::call_ctx(&svc, "caller");
    assert!(svc.active_caller(&next_turn).await.is_ok());
    assert!(svc.active_caller(&ctx).await.is_err(), "its call was ended");
}

#[tokio::test]
async fn stopping_a_working_chat_refuses_its_calls_until_it_is_idle() {
    let port = FakePort::new();
    port.add_chat("caller");
    port.update("caller", |c| c.working = true);
    let (svc, _) = service_with(port.clone(), "caller");
    svc.cascade_stop("caller", None).await;
    announce(&svc, "caller").await;
    assert!(svc.is_stopping("caller"));
    port.update("caller", |c| c.working = false);
    announce(&svc, "caller").await;
    assert!(!svc.is_stopping("caller"));
}

/// The key must not depend on which tasks are still open: two calls from one
/// tree would otherwise hold different locks.
#[tokio::test]
async fn one_tree_shares_one_key_and_a_creator_cycle_ends() {
    let port = FakePort::new();
    let top = port.add_chat("top");
    port.add_chat("mid");
    port.update("mid", |c| c.created_by_chat_id = Some("top".into()));
    port.add_chat("leaf");
    port.update("leaf", |c| c.created_by_chat_id = Some("mid".into()));
    let (svc, _) = service_with(port.clone(), "top");
    let leaf = port.lock().chats["leaf"].clone();
    assert_eq!(svc.tree_key(&top).await.unwrap(), "top");
    assert_eq!(svc.tree_key(&leaf).await.unwrap(), "top");
    assert_eq!(svc.depth_of(&leaf).await.unwrap(), 2);

    port.update("top", |c| c.created_by_chat_id = Some("leaf".into()));
    assert_eq!(svc.depth_of(&leaf).await.unwrap(), MAX_DEPTH + 1);
}

#[tokio::test]
async fn idle_close_reserves_the_same_tree_as_delegation_and_checks_persisted_tasks() {
    use crate::test_fixture::{delegated, fixture};

    let f = fixture();
    let creating_task = f.svc.tree_locks.acquire("parent").await;
    assert!(f.svc.reserve_idle_close("parent").await.is_none());
    drop(creating_task);

    let reservation = f.svc.reserve_idle_close("parent").await.unwrap();
    assert!(f.svc.tree_locks.get("parent").try_lock_owned().is_err());
    drop(reservation);

    let task = delegated(&f).await;
    assert!(f.svc.reserve_idle_close("parent").await.is_none());
    assert!(
        f.svc
            .reserve_idle_close(&task.child_chat_id)
            .await
            .is_none()
    );
}

#[tokio::test]
async fn paused_prompts_after_stop_refuse_sends_until_the_next_turn() {
    use crate::test_support::call_ctx;
    use crate::tools::Tool;

    let f = crate::test_fixture::fixture();
    f.port.add_chat("target");
    f.svc.cascade_stop("parent", None).await;
    f.port.update("parent", |chat| chat.queued_only = true);
    announce(&f.svc, "parent").await;

    let args = serde_json::json!({"chatId": "target", "message": "hello"});
    let late = call_ctx(&f.svc, "parent");
    let err = Tool::ChatSend
        .run(&f.svc, &late, args.clone())
        .await
        .unwrap_err();
    assert_eq!(err.code, ErrorCode::CallerNotActive);
    assert!(f.port.lock().sent.is_empty());

    f.port.update("parent", |chat| chat.queued_only = false);
    let next = call_ctx(&f.svc, "parent");
    let sent = Tool::ChatSend.run(&f.svc, &next, args).await.unwrap();
    assert_eq!(sent["delivery"], "started");
}

#[tokio::test]
async fn late_offload_keeps_the_resumed_session_credential() {
    let port = FakePort::new();
    port.add_chat("caller");
    let (svc, _) = service_with(port, "caller");
    svc.revoke("caller");
    let launch = svc.issue_launch("caller", "resumed").await;
    svc.on_event(&mainframe_types::events::DaemonEvent::ChatOffloaded {
        chat_id: "caller".into(),
    })
    .await;
    let caller = svc.credentials().resolve(launch.token.expose()).unwrap();
    assert_eq!(caller.session_id, "resumed");
}

#[tokio::test]
async fn a_launch_carries_the_prompt_of_its_own_catalogue() {
    use crate::ports::BotKind::{Private, Shared};
    let port = FakePort::new();
    let (svc, _) = service_with(port.clone(), "caller");
    for (chat, kind) in [("private", Private), ("shared", Shared)] {
        port.lock().bots.insert(chat.into(), kind);
    }
    for (chat, bot) in [
        ("caller", None),
        ("private", Some(Private)),
        ("shared", Some(Shared)),
    ] {
        let launch = svc.issue_launch(chat, "s").await;
        assert_eq!(launch.system_prompt, crate::system_prompt(bot), "{chat}");
    }
    port.lock().bot_reads_fail = true;
    let unread = svc.issue_launch("caller", "s").await;
    assert_eq!(unread.system_prompt, crate::system_prompt(Some(Shared)));
}
