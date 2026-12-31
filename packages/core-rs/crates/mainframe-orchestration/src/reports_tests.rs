use mainframe_types::chat::ChatStatus;
use mainframe_types::events::{ChatUpdatedReason, DaemonEvent};
use serde_json::{Value, json};

use super::*;
use crate::test_fixture::{Fixture, delegated, finish, fixture};
use crate::test_support::{announce, call_ctx, service_with_tasks, wire_chat};
use crate::tools::Tool;

pub(super) async fn call(f: &Fixture, ctx: &CallCtx, tool: Tool, args: Value) -> Value {
    tool.run(&f.svc, ctx, args).await.unwrap()
}

/// Has the parent start a chat with work, and returns the chat's id.
pub(super) async fn start(f: &Fixture) -> String {
    let out = call(f, &f.ctx, Tool::ChatLaunch, json!({ "prompt": "go" })).await;
    assert_eq!(out["reportBack"], true);
    out["chatId"].as_str().unwrap().to_owned()
}

/// Everything `chat` was sent or steered, but the prompts it started with.
pub(super) fn received(f: &Fixture, chat: &str) -> Vec<String> {
    let state = f.port.lock();
    let sent = state.sent.iter().chain(&state.steered);
    sent.filter(|(to, text)| to == chat && !text.contains("kind=\"launch\""))
        .map(|(_, text)| text.clone())
        .collect()
}

#[tokio::test]
async fn two_started_chats_each_report_once_to_the_chat_that_ended_its_turn() {
    let f = fixture();
    let (first, second) = (start(&f).await, start(&f).await);
    finish(&f, "parent", "started both").await;
    assert!(received(&f, "parent").is_empty());

    finish(&f, &first, "first is done").await;
    announce(&f.svc, &first).await;
    let got = received(&f, "parent");
    assert_eq!(got.len(), 1, "{got:?}");
    assert!(got[0].contains(&format!("chat=\"{first}\" status=\"completed\"")));
    assert!(got[0].contains("first is done"));

    finish(&f, "parent", "noted").await;
    finish(&f, &second, "second is done").await;
    finish(&f, "parent", "noted").await;
    // The person goes on in a started chat: nobody asked for that.
    f.port.update(&first, |c| c.working = true);
    finish(&f, &first, "an answer for the person").await;

    let got = received(&f, "parent");
    assert_eq!(got.len(), 2, "{got:?}");
    assert!(got[1].contains("second is done"));
}

#[tokio::test]
async fn a_started_chat_is_no_task() {
    let f = fixture();
    let mut events = f.svc.port.subscribe();
    let chat = start(&f).await;
    let listed = call(&f, &f.ctx, Tool::TaskStatus, json!({})).await;
    assert_eq!(listed["tasks"], json!([]));
    f.svc.cascade_stop("parent", None).await;
    assert!(f.port.lock().interrupted.is_empty());
    finish(&f, &chat, "done").await;
    while let Ok(event) = events.try_recv() {
        assert!(!matches!(event, DaemonEvent::DelegatedTaskUpdated { .. }));
    }
}

#[tokio::test]
async fn a_failed_or_stopped_chat_says_so() {
    for (reason, status, why) in [
        (
            ChatUpdatedReason::Error,
            "failed",
            "The session's turn failed.",
        ),
        (
            ChatUpdatedReason::Interrupted,
            "interrupted",
            "The session was interrupted.",
        ),
    ] {
        let f = fixture();
        let chat = start(&f).await;
        f.port.update("parent", |c| c.working = false);
        f.port.update(&chat, |c| c.working = false);
        f.svc
            .on_event(&DaemonEvent::ChatUpdated {
                chat: wire_chat(&chat),
                reason: Some(reason),
            })
            .await;
        let got = received(&f, "parent");
        assert_eq!(got.len(), 1, "{got:?}");
        assert!(got[0].contains(&format!("status=\"{status}\"")) && got[0].contains(why));
    }
}

#[tokio::test]
async fn a_chat_reports_after_its_own_tasks_and_started_chats() {
    for tool in [Tool::DelegateTask, Tool::ChatLaunch] {
        let f = fixture();
        let chat = start(&f).await;
        finish(&f, "parent", "started").await;
        let ctx = call_ctx(&f.svc, &chat);
        let args = match tool {
            Tool::DelegateTask => json!({ "task": "part" }),
            _ => json!({ "prompt": "part" }),
        };
        let out = call(&f, &ctx, tool, args).await;
        let nested = out["childChatId"].as_str().or(out["chatId"].as_str());
        finish(&f, &chat, "waiting for the part").await;
        assert!(received(&f, "parent").is_empty());

        finish(&f, nested.unwrap(), "part done").await;
        assert_eq!(received(&f, &chat).len(), 1);
        assert!(received(&f, "parent").is_empty());

        finish(&f, &chat, "all done").await;
        let got = received(&f, "parent");
        assert_eq!(got.len(), 1, "{got:?}");
        assert!(got[0].contains("all done"));
    }
}

#[tokio::test]
async fn a_follow_up_gets_its_own_report() {
    let f = fixture();
    let chat = start(&f).await;
    finish(&f, &chat, "first").await;
    finish(&f, "parent", "noted").await;
    f.port.update("parent", |c| c.working = true);
    let send = json!({ "chatId": chat, "message": "and this" });
    let out = call(&f, &f.ctx, Tool::ChatSend, send).await;
    assert_eq!(out["reportBack"], true);
    finish(&f, &chat, "second").await;
    finish(&f, "parent", "noted").await;
    let all = received(&f, "parent").join("\n");
    assert_eq!(all.matches("<mainframe-task-result ").count(), 2, "{all}");
    assert!(all.contains("second"));
}

#[tokio::test]
async fn only_a_started_chat_reports() {
    let f = fixture();
    f.port.add_chat("other");
    let task = delegated(&f).await;
    let child = &task.child_chat_id;
    f.port.update(child, |c| c.task_id = Some(task.id.clone()));
    finish(&f, child, "task done").await;
    for chat in ["other", child] {
        let send = json!({ "chatId": chat, "message": "hi" });
        let out = call(&f, &f.ctx, Tool::ChatSend, send).await;
        assert_eq!(out["reportBack"], false, "{chat}");
    }
    for args in [json!({}), json!({ "prompt": "go", "reportBack": false })] {
        let out = call(&f, &f.ctx, Tool::ChatLaunch, args).await;
        assert_eq!(out["reportBack"], false);
    }
    f.port.update("parent", |c| c.in_automation_run = true);
    let out = call(&f, &f.ctx, Tool::ChatLaunch, json!({ "prompt": "go" })).await;
    assert_eq!(out["reportBack"], false);
    assert!(
        f.svc
            .tasks
            .awaited("parent")
            .await
            .unwrap()
            .iter()
            .all(|t| !is_report(t))
    );
}

#[tokio::test]
async fn a_chat_the_starter_stopped_itself_does_not_report() {
    let f = fixture();
    let chat = start(&f).await;
    call(&f, &f.ctx, Tool::ChatInterrupt, json!({ "chatId": chat })).await;
    announce(&f.svc, &chat).await;
    finish(&f, "parent", "stopped it").await;
    assert!(received(&f, "parent").is_empty());
}

#[tokio::test]
async fn nothing_is_told_once_either_chat_is_closed() {
    for finished_first in [false, true] {
        let f = fixture();
        let (archived, deleted) = (start(&f).await, start(&f).await);
        if finished_first {
            finish(&f, &archived, "done").await;
            finish(&f, &deleted, "done").await;
        }
        f.port
            .update(&archived, |c| c.status = ChatStatus::Archived);
        f.port.remove(&deleted);
        f.tasks
            .rows
            .lock_recover()
            .retain(|t| t.child_chat_id != deleted);
        announce(&f.svc, &archived).await;
        announce(&f.svc, &deleted).await;
        finish(&f, "parent", "over").await;
        assert!(received(&f, "parent").is_empty(), "{finished_first}");
        assert!(f.svc.tasks.awaited("parent").await.unwrap().is_empty());
        assert!(!f.svc.has_tracked_tasks());
    }

    let f = fixture();
    let chat = start(&f).await;
    f.port.update("parent", |c| {
        c.working = false;
        c.status = ChatStatus::Archived;
    });
    finish(&f, &chat, "done").await;
    assert!(received(&f, "parent").is_empty());
    assert!(!f.svc.outbox.has_for("parent"));
}

#[tokio::test]
async fn a_chat_that_owes_a_result_is_told_that_the_chat_it_waits_for_was_closed() {
    for (deleted, finished_first, told) in [
        (false, false, "The session was closed before it finished."),
        (true, false, "The session was closed before it finished."),
        (false, true, "the part"),
    ] {
        let f = fixture();
        let chat = start(&f).await;
        finish(&f, "parent", "started").await;
        let args = json!({ "prompt": "part" });
        let out = call(&f, &call_ctx(&f.svc, &chat), Tool::ChatLaunch, args).await;
        let nested = out["chatId"].as_str().unwrap();
        if finished_first {
            finish(&f, nested, "the part").await;
        } else {
            finish(&f, &chat, "waiting for the part").await;
        }
        if deleted {
            f.port.remove(nested);
        } else {
            f.port.update(nested, |c| c.status = ChatStatus::Archived);
        }
        announce(&f.svc, nested).await;
        if finished_first {
            finish(&f, &chat, "waiting for the part").await;
        }
        let got = received(&f, &chat);
        assert_eq!(got.len(), 1, "{got:?}");
        assert!(got[0].contains(told), "{got:?}");
        assert!(received(&f, "parent").is_empty());

        finish(&f, &chat, "went on without it").await;
        let got = received(&f, "parent");
        assert_eq!(got.len(), 1, "{got:?}");
        assert!(got[0].contains("went on without it"));
    }
}

#[tokio::test]
async fn reports_survive_a_restart() {
    let f = fixture();
    let (finished, cut_off) = (start(&f).await, start(&f).await);
    finish(&f, &finished, "done before").await;
    f.port.update("parent", |c| c.working = false);
    f.port.update(&cut_off, |c| c.working = false);

    let (svc, _ctx) = service_with_tasks(f.port.clone(), f.tasks.clone(), "parent");
    svc.reconcile_boot().await;
    announce(&svc, "parent").await;
    assert!(
        received(&f, "parent").is_empty(),
        "nothing wakes it at boot"
    );

    f.port.update("parent", |c| c.working = true);
    announce(&svc, "parent").await;
    f.port.update("parent", |c| c.working = false);
    announce(&svc, "parent").await;
    let all = received(&f, "parent").join("\n");
    assert_eq!(all.matches("<mainframe-task-result ").count(), 2, "{all}");
    assert!(all.contains("done before"));
    assert!(all.contains(&format!("chat=\"{cut_off}\" status=\"interrupted\"")));
}
