use mainframe_types::chat::ChatStatus;
use mainframe_types::events::{ChatUpdatedReason, DaemonEvent};
use mainframe_types::orchestration::TaskDelivery;
use serde_json::json;

use super::tests::{call, received, start};
use super::waiting_tests::ask;
use crate::test_fixture::{Fixture, delegated, finish, fixture};
use crate::test_support::{announce, call_ctx, wire_chat};
use crate::tools::Tool;

/// The end of the stopped turn, which can arrive after the next message.
async fn announce_interrupted(f: &Fixture, chat: &str) {
    let event = DaemonEvent::ChatUpdated {
        chat: wire_chat(chat),
        reason: Some(ChatUpdatedReason::Interrupted),
    };
    f.svc.on_event(&event).await;
}

#[tokio::test]
async fn work_sent_right_after_an_interrupt_is_reported() {
    for (still_stopping, delivery) in [(true, "queued"), (false, "started")] {
        let f = fixture();
        let chat = start(&f).await;
        call(&f, &f.ctx, Tool::ChatInterrupt, json!({ "chatId": chat })).await;
        f.port.update(&chat, |c| c.working = still_stopping);
        let send = json!({ "chatId": chat, "message": "do this instead" });
        let out = call(&f, &f.ctx, Tool::ChatSend, send).await;
        assert_eq!(out["delivery"], delivery);
        assert_eq!(out["reportBack"], true);

        if still_stopping {
            f.port.update(&chat, |c| c.working = false);
        }
        announce_interrupted(&f, &chat).await;
        finish(&f, "parent", "redirected it").await;
        assert!(received(&f, "parent").is_empty(), "{delivery}");

        finish(&f, &chat, "did that instead").await;
        let got = received(&f, "parent");
        assert_eq!(got.len(), 1, "{delivery}: {got:?}");
        assert!(got[0].contains("status=\"completed\"") && got[0].contains("did that instead"));
    }
}

#[tokio::test]
async fn a_stop_keeps_what_started_chats_told_for_the_next_turn() {
    let f = fixture();
    let (finished, asking) = (start(&f).await, start(&f).await);
    finish(&f, &finished, "the answer").await;
    ask(&f, &asking);
    announce(&f.svc, &asking).await;

    f.svc.cascade_stop("parent", None).await;
    announce(&f.svc, "parent").await;
    f.port.update("parent", |c| c.working = false);
    announce_interrupted(&f, "parent").await;
    assert!(
        received(&f, "parent").is_empty(),
        "a Stop starts no new turn"
    );

    f.port.update("parent", |c| c.working = true);
    announce(&f.svc, "parent").await;
    for _ in 0..2 {
        f.port.update("parent", |c| c.working = false);
        announce(&f.svc, "parent").await;
    }
    let got = received(&f, "parent").join("\n");
    assert!(
        got.contains("the answer") && got.contains("(Bash)"),
        "{got}"
    );
}

/// The user's Stop on a chat that holds a report itself still ends its own.
#[tokio::test]
async fn a_stopped_chat_reports_that_it_was_stopped_whatever_it_holds() {
    let f = fixture();
    let chat = start(&f).await;
    finish(&f, "parent", "started").await;
    let ctx = call_ctx(&f.svc, &chat);
    let out = call(&f, &ctx, Tool::ChatLaunch, json!({ "prompt": "part" })).await;
    finish(&f, out["chatId"].as_str().unwrap(), "the part").await;
    f.svc.cascade_stop(&chat, None).await;
    f.port.update(&chat, |c| c.working = false);
    announce_interrupted(&f, &chat).await;
    let got = received(&f, "parent");
    assert_eq!(got.len(), 1, "{got:?}");
    assert!(got[0].contains("status=\"interrupted\""));
}

#[tokio::test]
async fn archiving_the_starter_drops_the_reports_its_stop_kept() {
    let f = fixture();
    let chat = start(&f).await;
    finish(&f, &chat, "the answer").await;
    f.svc.cascade_stop("parent", None).await;
    f.port.update("parent", |c| {
        c.working = false;
        c.status = ChatStatus::Archived;
    });
    announce(&f.svc, "parent").await;
    assert!(!f.svc.outbox.has_for("parent"));
    assert_eq!(f.tasks.all()[0].delivery, TaskDelivery::Dropped);
}

/// The person stops the parent while its task waits for a session of its own.
#[tokio::test]
async fn a_cancelled_task_is_not_restarted_by_what_it_held() {
    let f = fixture();
    let child = delegated(&f).await.child_chat_id;
    let ctx = call_ctx(&f.svc, &child);
    let out = call(&f, &ctx, Tool::ChatLaunch, json!({ "prompt": "part" })).await;
    let started = out["chatId"].as_str().unwrap();
    ask(&f, started);
    announce(&f.svc, started).await;
    let before = received(&f, &child).len();

    f.svc.cascade_stop("parent", None).await;
    announce_interrupted(&f, &child).await;
    assert_eq!(received(&f, &child).len(), before);
    assert!(f.svc.outbox.has_for(&child));
}

#[tokio::test]
async fn a_report_that_finishes_after_a_stop_wakes_the_stopped_chat() {
    let f = fixture();
    let (before, after) = (start(&f).await, start(&f).await);
    finish(&f, &before, "the first answer").await;
    f.svc.cascade_stop("parent", None).await;
    f.port.update("parent", |c| c.working = false);
    announce_interrupted(&f, "parent").await;
    assert!(received(&f, "parent").is_empty());

    finish(&f, &after, "the second answer").await;
    let got = received(&f, "parent").join("\n");
    assert!(
        got.contains("the first answer") && got.contains("the second answer"),
        "{got}"
    );
}

#[tokio::test]
async fn a_stopped_chat_that_holds_a_report_reads_as_idle() {
    let f = fixture();
    let started = start(&f).await;
    finish(&f, &started, "the answer").await;
    f.svc.cascade_stop("parent", None).await;
    f.port.update("parent", |c| c.working = false);
    announce_interrupted(&f, "parent").await;

    f.port.add_chat("other");
    let ctx = call_ctx(&f.svc, "other");
    let wait = json!({ "chatId": "parent", "timeoutMs": 1000 });
    let out = call(&f, &ctx, Tool::ChatWait, wait).await;
    assert_eq!(
        (&out["state"], &out["matched"]),
        (&json!("idle"), &json!("idle"))
    );
    assert!(f.svc.outbox.has_for("parent"), "it still gets the report");
}
