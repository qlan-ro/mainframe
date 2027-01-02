use std::sync::Arc;
use std::sync::atomic::Ordering;

use mainframe_computer::protocol::{FromHelper, ToHelper};
use mainframe_types::adapter::EffortLevel;
use mainframe_types::events::DaemonEvent;
use mainframe_types::orchestration::{TaskDelivery, TaskStatus};
use mainframe_types::settings::ExecutionMode;
use mainframe_types::settings_kv::SettingsKv as _;

use super::*;
use crate::test_computer::Computer;

#[path = "computer_run_tests/support.rs"]
mod support;
use support::*;

#[tokio::test]
async fn a_goal_runs_on_the_chosen_model_and_the_next_one_does_not_ask_again() {
    let c = start().await;
    let (reply, child) = tokio::join!(
        c.call("chat", "computer_run", goal("seeAndControl")),
        async {
            let child = started(&c, 1).await.child_chat_id;
            let acted = press_save(&c, &child).await;
            assert_eq!(acted["isError"], false, "{acted}");
            let second = c.call("chat", "computer_run", goal("seeOnly")).await;
            assert!(refusal(&second).contains("still works on a goal"));
            finish(&c, &child, "Saved. The title is Draft.").await;
            child
        }
    );
    let result = &reply["structuredContent"];
    assert_eq!(result["status"], "completed", "{reply}");
    assert_eq!(result["summary"], "Saved. The title is Draft.");
    let launched = c.port.lock().launched[0].clone();
    assert_eq!(
        (launched.adapter_id.as_str(), launched.model.as_deref()),
        ("codex", Some("quick"))
    );
    assert_eq!(
        (launched.effort, launched.fast),
        (Some(EffortLevel::Low), Some(true))
    );
    assert_eq!(launched.permission_mode, ExecutionMode::Default);
    assert!(c.port.lock().sent[0].1.contains("Save the note"));
    let asked = ("chat".into(), "Chat chat".into(), "Codex > Claude".into());
    assert_eq!(questions(&c), [asked]);

    // Its goal is over, so it has the approval no more.
    let look = c.call(&child, "computer_observe", json!({})).await;
    assert!(refusal(&look).contains("approval for the app is over"));

    let (reply, ()) = tokio::join!(c.call("chat", "computer_run", goal("seeOnly")), async {
        let child = started(&c, 2).await.child_chat_id;
        let acted = press_save(&c, &child).await;
        assert!(refusal(&acted).contains("See only"));
        finish(&c, &child, "Looked.").await;
    });
    assert_eq!(reply["structuredContent"]["status"], "completed");
    assert_eq!(questions(&c).len(), 1);
    // The panel named Codex, so the chat's own Claude gets no picture.
    let own = c.call("chat", "computer_observe", json!({})).await;
    assert!(refusal(&own).contains("no approved app"));
}

#[tokio::test]
async fn a_sandboxed_codex_chat_asks_for_no_app_that_claude_would_use() {
    let c = start().await;
    c.port
        .update("chat", |chat| chat.adapter_id = "codex".into());
    let chosen = json!({ "adapterId": "claude", "model": "default" }).to_string();
    let set = c.settings.set("general", "computerUse.model", &chosen);
    set.await.unwrap();
    let reply = c.call("chat", "computer_run", goal("seeOnly")).await;
    assert!(refusal(&reply).contains("sandbox"), "{reply}");
    assert_eq!(questions(&c), []);
}

/// Two calls overlapped, and the other one got its app after this one did.
#[tokio::test]
async fn a_goal_does_not_run_in_an_app_the_chat_was_given_since() {
    let c = start().await;
    let computer = Arc::clone(&c.computer);
    *c.tasks.before_insert.lock().unwrap() = Some(Box::pin(async move {
        let never = tokio_util::sync::CancellationToken::new();
        let other = mainframe_computer::AppRequest {
            chat_id: "chat".into(),
            chat_title: "Chat chat".into(),
            provider: mainframe_computer::Provider::new("codex", "Codex"),
            reports_to: Some(mainframe_computer::Provider::new("claude", "Claude")),
            app: target("com.example.Other").unwrap(),
            mode: ComputerMode::SeeAndControl,
            process: never.clone(),
        };
        let wait = Duration::from_secs(5);
        let given = computer.request_app(other, wait, &never).await.unwrap();
        assert!(matches!(given, ComputerState::Active { .. }));
    }));
    let reply = c.call("chat", "computer_run", goal("seeAndControl")).await;
    assert!(refusal(&reply).contains("no approved app"), "{reply}");
    let task = c.tasks.all().pop().unwrap();
    assert_eq!(task.status, TaskStatus::Cancelled);
    let look = c.call(&task.child_chat_id, "computer_observe", json!({}));
    assert!(refusal(&look.await).contains("is over"));
    assert!(c.port.lock().sent.is_empty());
}

#[tokio::test]
async fn a_temporary_chat_works_itself_and_leaves_no_child_behind() {
    let c = start().await;
    c.port.update("chat", |chat| chat.temporary = true);
    assert_eq!(c.computer_tools("chat").await, 5);
    let run = c.call("chat", "computer_run", goal("seeOnly")).await;
    assert!(refusal(&run).contains("temporary chat"), "{run}");
    assert_eq!(questions(&c), []);
    c.approve("seeOnly").await;
    assert_eq!(questions(&c)[0].2, "Claude");
    c.look().await;
    choose(&c, "gone").await;
    c.approve("seeOnly").await;
    let state = c.port.lock();
    assert!(state.launched.is_empty() && state.notices.is_empty());
}

#[tokio::test]
async fn a_session_whose_goal_cannot_be_read_starts_without_the_clis_own_tools() {
    let c = start().await;
    c.tasks.fail_reads.store(true, Ordering::SeqCst);
    assert!(c.svc.issue_launch("chat", "s").await.only_these_tools);
}

#[tokio::test]
async fn a_child_has_two_tools_and_can_neither_ask_nor_delegate() {
    let c = start().await;
    let names = |all: Vec<String>| {
        let named = all.into_iter().filter(|name| name.starts_with("computer_"));
        named.collect::<Vec<_>>()
    };
    assert_eq!(
        names(c.tools("chat").await),
        ["computer_status", "computer_release", "computer_run"]
    );
    let forged = json!({ "task": "t", "role": "computer" });
    let forged = c.call("chat", "delegate_task", forged).await;
    assert!(refusal(&forged).contains("only for computer_run"));

    let (_, ()) = tokio::join!(c.call("chat", "computer_run", goal("seeOnly")), async {
        let child = started(&c, 1).await.child_chat_id;
        let two = ["computer_observe", "computer_act"];
        assert_eq!(c.tools(&child).await, two);
        let launch = c.svc.issue_launch(&child, "s").await;
        assert!(launch.only_these_tools);
        assert!(!launch.system_prompt.contains("delegate_task"));
        for (tool, args) in [
            (
                "computer_request_app",
                json!({ "app": "com.example.Other" }),
            ),
            ("computer_run", goal("seeAndControl")),
            ("computer_release", json!({})),
            ("delegate_task", json!({ "task": "t" })),
            ("chat_send", json!({ "chatId": "chat", "message": "m" })),
        ] {
            let refused = refusal(&c.call(&child, tool, args).await);
            assert!(refused.contains("one goal in one app"), "{tool}: {refused}");
        }
        let state = c.svc.computer_state(&child).await.unwrap();
        assert_eq!(state, ComputerState::Off);
        finish(&c, &child, "Looked.").await;
    });
    assert_eq!(questions(&c).len(), 1);
    assert_eq!(c.tasks.all().len(), 1);
    assert!(!c.svc.issue_launch("chat", "s").await.only_these_tools);
}

#[tokio::test]
async fn plan_mode_of_the_chat_holds_for_its_child() {
    let c = start().await;
    let (_, ()) = tokio::join!(
        c.call("chat", "computer_run", goal("seeAndControl")),
        async {
            let child = started(&c, 1).await.child_chat_id;
            c.port.update("chat", |chat| chat.plan_mode = true);
            let look = c.call(&child, "computer_observe", json!({})).await;
            assert!(refusal(&look).contains("plan mode"));
            finish(&c, &child, "Stopped.").await;
        }
    );
    let control = c.call("chat", "computer_run", goal("seeAndControl")).await;
    assert!(refusal(&control).contains("plan mode"));

    // The approval to control from before the plan is asked for anew.
    let (_, ()) = tokio::join!(c.call("chat", "computer_run", goal("seeOnly")), async {
        let child = started(&c, 2).await.child_chat_id;
        assert!(c.port.lock().launched[1].plan_mode);
        let acted = press_save(&c, &child).await;
        assert!(refusal(&acted).contains("See only"));
        finish(&c, &child, "Looked.").await;
    });
    assert_eq!(questions(&c).len(), 2);
    assert_eq!(acts(&c), 0);
}

type EndIt = fn(&Computer) -> crate::ports::BoxFuture<'_, ()>;

#[tokio::test]
async fn every_end_of_the_approval_ends_the_child_and_nothing_follows() {
    let ways: [(&str, TaskStatus, EndIt); 4] = [
        ("the strip", TaskStatus::Cancelled, |c| {
            Box::pin(async { c.computer.stop("chat") })
        }),
        ("the chat's Stop", TaskStatus::Cancelled, |c| {
            Box::pin(async { drop(c.svc.cascade_stop("chat", None).await) })
        }),
        ("archiving", TaskStatus::Cancelled, |c| {
            Box::pin(async {
                let chat_id = "chat".into();
                c.svc.on_event(&DaemonEvent::ChatEnded { chat_id }).await;
            })
        }),
        ("a takeover", TaskStatus::Interrupted, |c| {
            Box::pin(async {
                let received = c.helper.received();
                let grant_id = received.iter().find_map(|message| match message {
                    ToHelper::Act { grant_id, .. } => Some(grant_id.clone()),
                    _ => None,
                });
                let (chat_id, grant_id) = ("chat".into(), grant_id.unwrap());
                c.helper
                    .event(FromHelper::PersonTookOver { chat_id, grant_id });
            })
        }),
    ];
    for (way, status, end) in ways {
        let c = Arc::new(start().await);
        let runs = Arc::clone(&c);
        let run = tokio::spawn(async move {
            runs.call("chat", "computer_run", goal("seeAndControl"))
                .await
        });
        let task = started(&c, 1).await;
        let child = task.child_chat_id;
        assert_eq!(press_save(&c, &child).await["isError"], false);

        end(&c).await;
        until(|| c.port.lock().interrupted.contains(&child)).await;
        let look = c.call(&child, "computer_observe", json!({})).await;
        assert!(refusal(&look).contains("is over"), "{way}: {look}");
        assert_eq!(acts(&c), 1, "{way}");
        let task = c.tasks.find(&task.id).unwrap();
        assert_eq!(task.status, status, "{way}");
        let told = task.delivery != TaskDelivery::Dropped;
        assert_eq!(told, status == TaskStatus::Interrupted, "{way}");
        c.port.touch(&child);
        run.abort();
    }
}

#[tokio::test]
async fn a_model_that_cannot_run_falls_back_to_the_chats_own_and_says_so_once() {
    let c = start().await;
    choose(&c, "gone").await;
    assert_eq!(c.computer_tools("chat").await, 5);
    assert_eq!(c.port.lock().notices, []);
    c.approve("seeOnly").await;
    assert_eq!(questions(&c)[0].2, "Claude");
    c.look().await;

    // A chat that started while the model was there still gives goals.
    let (_, ()) = tokio::join!(c.call("chat", "computer_run", goal("seeOnly")), async {
        let child = started(&c, 1).await.child_chat_id;
        let own = c.port.lock().launched[0].clone();
        assert_eq!((own.adapter_id.as_str(), own.effort), ("claude", None));
        assert_eq!(own.model.as_deref(), Some("default"));
        finish(&c, &child, "Looked.").await;
    });
    let notices = c.port.lock().notices.clone();
    assert_eq!(notices.len(), 1, "{notices:?}");
    assert_eq!(notices[0].0, "chat");
    assert!(notices[0].1.contains("Codex doesn’t offer gone"));
}
