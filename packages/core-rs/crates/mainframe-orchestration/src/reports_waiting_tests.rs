use serde_json::json;

use super::tests::{call, received, start};
use crate::ports::{BotKind, PendingPermissionView};
use crate::test_fixture::{Fixture, finish, fixture};
use crate::test_support::{announce, call_ctx};
use crate::tools::Tool;

pub(super) fn ask(f: &Fixture, chat: &str) {
    f.port.update(chat, |c| {
        c.pending_permission = Some(PendingPermissionView {
            tool_name: "Bash".into(),
            summary: "rm".into(),
        });
    });
}

#[tokio::test]
async fn a_permission_request_is_told_once() {
    let f = fixture();
    let chat = start(&f).await;
    finish(&f, "parent", "started").await;
    for _ in 0..2 {
        ask(&f, &chat);
        announce(&f.svc, &chat).await;
        f.port.update(&chat, |c| c.pending_permission = None);
        announce(&f.svc, &chat).await;
        f.port.update("parent", |c| c.working = false);
        announce(&f.svc, "parent").await;
    }
    let got = received(&f, "parent");
    assert_eq!(got.len(), 1, "{got:?}");
    assert!(got[0].contains(&format!("from=\"{chat}\" kind=\"send\"")));
    assert!(got[0].contains("(Bash)"));

    finish(&f, &chat, "done").await;
    assert!(received(&f, "parent")[1].contains("done"));
}

#[tokio::test]
async fn a_request_answered_before_the_starter_is_idle_is_not_told() {
    let f = fixture();
    let chat = start(&f).await;
    ask(&f, &chat);
    announce(&f.svc, &chat).await;
    assert!(f.svc.outbox.has_for("parent"));
    f.port.update(&chat, |c| c.pending_permission = None);
    announce(&f.svc, &chat).await;
    finish(&f, "parent", "started").await;
    assert!(received(&f, "parent").is_empty());
}

#[tokio::test]
async fn what_chat_wait_already_returned_is_not_sent_again() {
    let f = fixture();
    let chat = start(&f).await;
    let wait = json!({ "chatId": chat });
    ask(&f, &chat);
    let out = call(&f, &f.ctx, Tool::ChatWait, wait.clone()).await;
    assert_eq!(out["report"]["status"], "running");
    announce(&f.svc, &chat).await;
    f.port.update(&chat, |c| c.pending_permission = None);

    finish(&f, &chat, "the answer").await;
    let out = call(&f, &f.ctx, Tool::ChatWait, wait).await;
    assert_eq!(out["report"]["status"], "completed");
    assert_eq!(out["lastAssistantText"], "the answer");
    finish(&f, "parent", "done").await;
    assert!(received(&f, "parent").is_empty());
}

/// The person went on in the chat before the starter heard of the first outcome.
#[tokio::test]
async fn an_outcome_read_while_the_chat_works_again_is_not_sent_again() {
    let f = fixture();
    let chat = start(&f).await;
    finish(&f, &chat, "the answer").await;
    f.port.update(&chat, |c| c.working = true);
    let wait = json!({ "chatId": chat, "timeoutMs": 1000 });
    let out = call(&f, &f.ctx, Tool::ChatWait, wait).await;
    assert_eq!(out["report"]["status"], "completed");
    finish(&f, "parent", "done").await;
    assert!(received(&f, "parent").is_empty());
}

#[tokio::test]
async fn chat_wait_leaves_a_report_open_while_nested_work_runs() {
    let f = fixture();
    let chat = start(&f).await;
    let ctx = call_ctx(&f.svc, &chat);
    call(&f, &ctx, Tool::DelegateTask, json!({ "task": "part" })).await;
    finish(&f, &chat, "waiting for the part").await;
    let out = call(&f, &f.ctx, Tool::ChatWait, json!({ "chatId": chat })).await;
    assert_eq!(out["report"]["status"], "running");
    assert_eq!(f.svc.tasks.awaited("parent").await.unwrap().len(), 1);
}

#[tokio::test]
async fn an_assistants_own_conversation_gets_its_reports() {
    let f = fixture();
    f.port.lock().bots.insert("parent".into(), BotKind::Private);
    let chat = start(&f).await;
    f.port.update("parent", |c| c.working = false);
    ask(&f, &chat);
    announce(&f.svc, &chat).await;
    f.port.update(&chat, |c| c.pending_permission = None);
    f.port.update("parent", |c| c.working = false);
    finish(&f, &chat, "done").await;
    let got = received(&f, "parent");
    assert_eq!(got.len(), 2, "{got:?}");
    assert!(got[0].contains("(Bash)") && got[1].contains("done"));
}
