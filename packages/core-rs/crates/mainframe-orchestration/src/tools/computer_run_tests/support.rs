use std::time::Duration;

use mainframe_computer::protocol::ToHelper;
use mainframe_types::adapter::EffortLevel;
use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent};
use mainframe_types::content::LeafContent;
use mainframe_types::orchestration::DelegatedTask;
use mainframe_types::settings_kv::SettingsKv as _;
use serde_json::{Value, json};

use crate::ports::AdapterView;
use crate::test_computer::Computer;
use crate::test_support::{announce, model};

const NOTES: &str = "com.apple.Notes";

/// Chats give their goals to `quick` on Codex, at low effort and fast.
pub(super) async fn start() -> Computer {
    let c = Computer::start().await;
    let mut quick = model("quick", &[EffortLevel::Low]);
    quick.supports_fast = Some(true);
    let codex = AdapterView {
        id: "codex".into(),
        name: "Codex".into(),
        models: vec![quick],
        ..c.port.lock().adapters[0].clone()
    };
    c.port.lock().adapters.push(codex);
    choose(&c, "quick").await;
    c
}

pub(super) async fn choose(c: &Computer, model: &str) {
    let chosen =
        json!({ "adapterId": "codex", "model": model, "effort": "low", "fast": true }).to_string();
    let set = c.settings.set("general", "computerUse.model", &chosen);
    set.await.unwrap();
}

pub(super) fn goal(mode: &str) -> Value {
    json!({ "app": NOTES, "goal": "Save the note and report its title", "mode": mode })
}

pub(super) async fn until(what: impl Fn() -> bool) {
    let wait = async {
        while !what() {
            tokio::task::yield_now().await;
        }
    };
    let limit = Duration::from_secs(5);
    tokio::time::timeout(limit, wait).await.expect("never");
}

/// The newest task, once its child has the prompt.
pub(super) async fn started(c: &Computer, count: usize) -> DelegatedTask {
    until(|| c.port.lock().sent.len() >= count).await;
    c.tasks.all().pop().unwrap()
}

/// The child's turn ends with `text`.
pub(super) async fn finish(c: &Computer, child: &str, text: &str) {
    let text = text.to_owned();
    let answer = ChatMessage {
        id: format!("{child}-answer"),
        chat_id: child.into(),
        r#type: ChatMessageType::Assistant,
        content: vec![MessageContent::Leaf(LeafContent::Text {
            text,
            parent_tool_use_id: None,
        })],
        timestamp: "t".into(),
        metadata: None,
    };
    c.port
        .lock()
        .messages
        .insert(child.into(), vec![answer.clone()]);
    c.port.update(child, |chat| chat.working = false);
    announce(&c.svc, child).await;
    c.port.touch(child);
}

pub(super) fn refusal(reply: &Value) -> String {
    assert_eq!(reply["isError"], true, "{reply}");
    reply["content"][0]["text"].as_str().unwrap().to_owned()
}

/// Who asked, and the names in the panel: who sees, and who else reads the account.
pub(super) fn questions(c: &Computer) -> Vec<(String, String, String)> {
    let received = c.helper.received().into_iter();
    let asked = received.filter_map(|message| match message {
        ToHelper::RequestApp {
            chat_id,
            chat_title,
            provider,
            reports_to,
            ..
        } => {
            let names = [Some(provider), reports_to].into_iter().flatten();
            Some((chat_id, chat_title, names.collect::<Vec<_>>().join(" > ")))
        }
        _ => None,
    });
    asked.collect()
}

pub(super) fn acts(c: &Computer) -> usize {
    let received = c.helper.received();
    let acts = received.iter();
    acts.filter(|m| matches!(m, ToHelper::Act { .. })).count()
}

/// Looks as `child` and presses Save.
pub(super) async fn press_save(c: &Computer, child: &str) -> Value {
    let seen = c.call(child, "computer_observe", json!({})).await;
    let text = seen["content"][0]["text"].as_str().unwrap();
    let (_, rest) = text.split_once("observationId: ").expect(text);
    let look = rest.lines().next().unwrap();
    let act = json!({ "observationId": look, "actions": [{ "kind": "press", "element": "e1" }] });
    c.call(child, "computer_act", act).await
}
