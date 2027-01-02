use mainframe_computer::fake::agreeable;
use mainframe_computer::protocol::{AppAnswer, FromHelper, ToHelper};
use mainframe_types::computer::StopReason;
use mainframe_types::events::{ChatUpdatedReason, DaemonEvent};
use mainframe_types::settings::ExecutionMode;
use mainframe_types::settings_kv::SettingsKv as _;

use super::*;
use crate::computer_access::ComputerTools;
use crate::ports::BotKind;
use crate::test_computer::Computer;
use crate::test_support::{service_with, wire_chat};

const NOTES: &str = "com.apple.Notes";

fn refusal(reply: &Value) -> String {
    assert_eq!(reply["isError"], true, "{reply}");
    reply["content"][0]["text"].as_str().unwrap().to_owned()
}

#[tokio::test]
async fn the_tools_are_listed_while_the_setting_is_on_also_without_a_helper() {
    let c = Computer::start().await;
    assert_eq!(c.computer_tools("chat").await, 5);
    let state = c.call("chat", "computer_status", json!({})).await;
    assert_eq!(state["structuredContent"]["state"], "ready");

    c.port.add_chat("plain");
    let (without, _) = service_with(c.port.clone(), "plain");
    let tools = without.computer_tools("plain", None).await;
    assert_eq!(tools, ComputerTools::None);

    c.helper.kill();
    while c.computer.state_of("chat").await != ComputerState::HelperMissing {
        tokio::task::yield_now().await;
    }
    assert_eq!(c.computer_tools("chat").await, 5);
    let args = json!({ "app": NOTES });
    let refused = refusal(&c.call("chat", "computer_request_app", args).await);
    assert!(refused.contains("helper isn't running"), "{refused}");
    c.settings
        .set("general", "computerUse.enabled", "false")
        .await
        .unwrap();
    assert_eq!(c.computer_tools("chat").await, 0);
}

#[tokio::test]
async fn claude_has_these_tools_at_once_and_looks_for_the_others() {
    let c = Computer::start().await;
    let list = c.rpc("chat", "tools/list", json!({})).await;
    for tool in list["tools"].as_array().unwrap() {
        let is_loaded = tool["_meta"]["anthropic/alwaysLoad"] == true;
        let name = tool["name"].as_str().unwrap();
        assert_eq!(is_loaded, name.starts_with("computer_"), "{name}");
    }
}

/// Many projects have a Coordinator, and the panel is read outside the app.
#[tokio::test]
async fn the_panel_names_a_bots_chat_with_its_project() {
    let c = Computer::start().await;
    c.port.lock().bots.insert("chat".into(), BotKind::Private);
    let args = json!({ "app": NOTES });
    c.call("chat", "computer_request_app", args).await;
    let named = |m: &ToHelper| match m {
        ToHelper::RequestApp { chat_title, .. } => Some(chat_title.clone()),
        _ => None,
    };
    let panels: Vec<_> = c.helper.received().iter().filter_map(named).collect();
    assert_eq!(panels, ["northwind / Chat chat"]);
}

#[tokio::test]
async fn side_and_temporary_chats_have_the_tools_and_automation_runs_do_not() {
    let c = Computer::start().await;
    for id in ["side", "temporary", "run", "by-run"] {
        let mut chat = c.port.add_chat(id);
        chat.working = true;
        chat.temporary = ["side", "temporary"].contains(&id);
        chat.in_automation_run = id == "run";
        chat.created_by_chat_id = (id == "by-run").then(|| "run".into());
        chat.parent_chat_id = (id == "side").then(|| "chat".into());
        c.port.put(chat);
    }
    for id in ["side", "temporary"] {
        assert_eq!(c.computer_tools(id).await, 5, "{id}");
        let args = json!({ "app": NOTES });
        let reply = c.call(id, "computer_request_app", args).await;
        assert_eq!(reply["structuredContent"]["state"], "active", "{id}");
        c.call(id, "computer_release", json!({})).await;
    }
    for id in ["run", "by-run"] {
        assert_eq!(c.computer_tools(id).await, 0, "{id}");
        let state = c.call(id, "computer_status", json!({})).await;
        assert!(refusal(&state).contains("automation run"), "{id}");
        let state = c.svc.computer_state(id).await.unwrap();
        assert_eq!(state, ComputerState::Off, "{id}");
    }
}

/// The CLI gave up on the call, so what the person says is for the next one.
#[tokio::test]
async fn an_answer_nobody_is_left_to_read_waits_for_the_next_call() {
    let c = Computer::start().await;
    let is_question = |m: &ToHelper| matches!(m, ToHelper::RequestApp { .. });
    c.helper.script(move |message| match message {
        ToHelper::RequestApp { .. } => None,
        other => agreeable(other),
    });
    let args = json!({ "app": NOTES });
    tokio::select! {
        reply = c.call("chat", "computer_request_app", args.clone()) => panic!("{reply}"),
        () = c.helper.wait_for(is_question) => {}
    }
    let answer = AppAnswer::Denied;
    c.helper.event(FromHelper::Answer { id: 1, answer });
    while c.computer.state_of("chat").await != ComputerState::Ready {
        tokio::task::yield_now().await;
    }
    let refused = refusal(&c.call("chat", "computer_request_app", args).await);
    assert!(refused.contains("The person said no"), "{refused}");
    let received = c.helper.received();
    assert_eq!(received.iter().filter(|m| is_question(m)).count(), 1);
}

/// A delegated child and a shared bot's conversation have neither the tools
/// nor any use of the grant their parent or another chat holds.
#[tokio::test]
async fn another_chat_a_child_and_a_bot_cannot_use_the_grant() {
    let c = Computer::start().await;
    c.approve("seeAndControl").await;
    for id in ["other", "child", "started", "by-task", "bot"] {
        let mut chat = c.port.add_chat(id);
        chat.working = true;
        if id == "child" {
            chat.task_id = Some("task".into());
        }
        if id == "by-task" {
            chat.created_by_chat_id = Some("started".into());
        }
        if id == "started" {
            // Between its creation and its task row.
            chat.parent_chat_id = Some("chat".into());
            chat.created_by_chat_id = Some("chat".into());
        }
        c.port.put(chat);
    }
    c.port.lock().bots.insert("bot".into(), BotKind::Shared);

    assert_eq!(c.computer_tools("other").await, 5);
    let observe = c.call("other", "computer_observe", json!({})).await;
    assert!(refusal(&observe).contains("no approved app"));
    let args = json!({ "app": NOTES });
    let request = c.call("other", "computer_request_app", args.clone()).await;
    assert!(refusal(&request).contains("Another chat"));
    c.call("other", "computer_release", json!({})).await;

    for (id, reason) in [
        ("child", "delegated chat"),
        ("started", "delegated chat"),
        ("by-task", "delegated chat"),
        ("bot", "shared bot"),
    ] {
        assert_eq!(c.computer_tools(id).await, 0, "{id}");
        for (tool, args) in [
            ("computer_status", json!({})),
            ("computer_request_app", args.clone()),
            ("computer_observe", json!({})),
            ("computer_release", json!({})),
        ] {
            let refused = refusal(&c.call(id, tool, args).await);
            assert!(refused.contains(reason), "{id} {tool}: {refused}");
        }
        assert_eq!(c.svc.computer_state(id).await.unwrap(), ComputerState::Off);
    }
    c.look().await;
}

#[tokio::test]
async fn plan_mode_is_refused_in_words_and_a_mode_without_approvals_still_asks() {
    let c = Computer::start().await;
    let args = |mode| json!({ "app": NOTES, "mode": mode });
    c.port.update("chat", |chat| chat.plan_mode = true);
    let control = c.call("chat", "computer_request_app", args("seeAndControl"));
    assert!(refusal(&control.await).contains("plan mode"));
    c.approve("seeOnly").await;
    c.look().await;

    // An approval from before the plan doesn't become a look during it.
    c.port.update("chat", |chat| chat.plan_mode = false);
    c.approve("seeAndControl").await;
    let look = c.look().await;
    c.port.update("chat", |chat| chat.plan_mode = true);
    let action = json!({ "kind": "press", "element": "e1" });
    let act = json!({ "observationId": look, "actions": [action] });
    for (tool, args) in [
        ("computer_observe", json!({})),
        ("computer_act", act.clone()),
    ] {
        assert!(refusal(&c.call("chat", tool, args).await).contains("plan mode"));
    }

    c.port.update("chat", |chat| {
        chat.plan_mode = false;
        chat.permission_mode = ExecutionMode::Yolo;
    });
    let asked = |all: &[ToHelper]| {
        let asked = all.iter();
        asked
            .filter(|m| matches!(m, ToHelper::RequestApp { .. }))
            .count()
    };
    let before = asked(&c.helper.received());
    c.approve("seeOnly").await;
    assert_eq!(asked(&c.helper.received()), before + 1);
    c.look().await;
}

#[tokio::test]
async fn a_stop_and_a_turn_cancelled_in_the_provider_end_the_grant() {
    let c = Computer::start().await;
    let reason = StopReason::Person;
    c.approve("seeOnly").await;
    c.svc
        .on_event(&DaemonEvent::ChatUpdated {
            chat: wire_chat("chat"),
            reason: Some(ChatUpdatedReason::Interrupted),
        })
        .await;
    let state = c.computer.state_of("chat").await;
    assert!(matches!(state, ComputerState::Stopped { reason: r, .. } if r == reason));

    c.svc.person_spoke("chat");
    c.approve("seeOnly").await;
    let before = c.helper.received().len();
    c.svc.cascade_stop("chat", None).await;
    let told = |m: &ToHelper| matches!(m, ToHelper::Release { chat_id, .. } if chat_id == "chat");
    let released = c.helper.wait_until(|all| all[before..].iter().any(told));
    tokio::time::timeout(Duration::from_secs(5), released)
        .await
        .unwrap();
    let state = c.computer.state_of("chat").await;
    assert!(matches!(state, ComputerState::Stopped { reason: r, .. } if r == reason));

    // Its turn ends, and another agent may start the next one.
    c.port.update("chat", |chat| chat.working = false);
    c.svc.settle_turn("chat").await;
    c.port.update("chat", |chat| chat.working = true);
    let args = json!({ "app": NOTES });
    let refused = refusal(&c.call("chat", "computer_request_app", args).await);
    assert!(refused.contains("pressed Stop"), "{refused}");
    c.svc.person_spoke("chat");
    c.approve("seeOnly").await;
}

#[test]
fn an_app_is_a_bundle_id_or_an_absolute_app_path() {
    for app in [
        "com.example.My-App",
        "/Users/me/build/My App.app",
        "/x/A.app/",
    ] {
        assert!(target(app).is_ok(), "{app}");
    }
    for app in [
        "",
        "Notes",
        "com..x",
        "build/My.app",
        "/x/../y/A.app",
        "/bin/sh",
        "/x\n/A.app",
    ] {
        assert!(target(app).is_err(), "{app}");
    }
}
