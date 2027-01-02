use mainframe_types::chat_text::truncate_with_ellipsis;
use mainframe_types::events::{ChatUpdatedReason, DaemonEvent};
use serde_json::json;

use super::tests::{call, received, start};
use crate::ports::{BotKind, PendingPermissionView};
use crate::test_fixture::{Fixture, finish, fixture};
use crate::test_support::{announce, call_ctx, wire_chat};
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

/// The event for a turn of `chat` that ended with `answer`.
fn turn_ended(chat: &str, answer: Option<&str>) -> DaemonEvent {
    let mut chat = wire_chat(chat);
    chat.last_answer = answer.map(|text| truncate_with_ellipsis(text, 10));
    DaemonEvent::ChatUpdated {
        chat,
        reason: Some(ChatUpdatedReason::Completed),
    }
}

/// Ends a turn of `chat` with `text` while a helper it started still runs.
async fn answer_before_helper_ends(f: &Fixture, chat: &str, text: &str) {
    f.port.update(chat, |c| c.background_work = true);
    finish(f, chat, text).await;
    f.svc.on_event(&turn_ended(chat, Some(text))).await;
}

#[tokio::test]
async fn a_report_followed_by_a_note_about_a_helper_arrives_with_the_note() {
    for tool in [Tool::ChatLaunch, Tool::DelegateTask] {
        let f = fixture();
        let args = match tool {
            Tool::ChatLaunch => json!({ "prompt": "go" }),
            _ => json!({ "task": "go" }),
        };
        let out = call(&f, &f.ctx, tool, args).await;
        let child = out["childChatId"].as_str().or(out["chatId"].as_str());
        let child = child.unwrap();
        finish(&f, "parent", "started").await;

        answer_before_helper_ends(&f, child, "The full report.").await;
        assert!(received(&f, "parent").is_empty());
        f.port.update(child, |c| {
            c.background_work = false;
            c.working = true;
        });
        finish(&f, child, "Nothing changes.").await;

        let got = received(&f, "parent");
        assert_eq!(got.len(), 1, "{got:?}");
        assert!(
            got[0].contains("\nThe full report.\n\nNothing changes.\n"),
            "{got:?}"
        );
    }
}

#[tokio::test]
async fn a_report_whose_helper_ends_without_a_note_arrives_once() {
    let f = fixture();
    let chat = start(&f).await;
    finish(&f, "parent", "started").await;
    answer_before_helper_ends(&f, &chat, "The full report.").await;
    f.port.update(&chat, |c| c.background_work = false);
    announce(&f.svc, &chat).await;

    let got = received(&f, "parent");
    assert_eq!(got.len(), 1, "{got:?}");
    assert_eq!(got[0].matches("The full report.").count(), 1);
}

#[tokio::test]
async fn a_report_heard_of_after_the_note_was_written_still_arrives() {
    let f = fixture();
    let chat = start(&f).await;
    finish(&f, "parent", "started").await;
    f.port.update(&chat, |c| c.background_work = true);
    finish(&f, &chat, "The full report.").await;
    finish(&f, &chat, "Nothing changes.").await;
    f.svc
        .on_event(&turn_ended(&chat, Some("The full report.")))
        .await;
    f.port.update(&chat, |c| c.background_work = false);
    f.svc
        .on_event(&turn_ended(&chat, Some("Nothing changes.")))
        .await;

    let got = received(&f, "parent");
    assert!(
        got[0].contains("\nThe full report.\n\nNothing changes.\n"),
        "{got:?}"
    );
}

#[tokio::test]
async fn a_turn_without_an_answer_brings_back_no_older_one() {
    let f = fixture();
    let chat = start(&f).await;
    finish(&f, "parent", "started").await;
    f.port.update(&chat, |c| c.background_work = true);
    finish(&f, &chat, "An answer to older work.").await;
    f.svc.on_event(&turn_ended(&chat, None)).await;
    f.port.update(&chat, |c| c.background_work = false);
    finish(&f, &chat, "The full report.").await;

    let got = received(&f, "parent");
    assert!(
        got[0].contains("The full report.") && !got[0].contains("older work"),
        "{got:?}"
    );
}

#[tokio::test]
async fn chat_wait_shows_the_newest_text_while_the_report_is_open() {
    let f = fixture();
    let chat = start(&f).await;
    answer_before_helper_ends(&f, &chat, "The full report.").await;
    finish(&f, &chat, "Still checking.").await;
    let out = call(&f, &f.ctx, Tool::ChatWait, json!({ "chatId": chat })).await;
    assert_eq!(out["report"]["status"], "running");
    assert_eq!(out["lastAssistantText"], "Still checking.");
}
