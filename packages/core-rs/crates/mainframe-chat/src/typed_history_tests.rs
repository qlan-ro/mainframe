//! A chat read back from its provider's transcript, for each block a turn can
//! carry ahead of the typed text.

use std::sync::Arc;

use mainframe_types::chat::{ChatMessage, MessageContent};
use mainframe_types::content::LeafContent;
use mainframe_types::file_reference::FileReference;
use mainframe_types::project_bots::{TurnInstructions, prepend_instructions};
use mainframe_types::session_folders;
use mainframe_types::sync::LockExt as _;
use mainframe_types::turn_context::{TurnContext, turn_preamble};
use serde_json::json;

use super::*;
use crate::chat_manager::ChatManager;
use crate::handoff::render::{MARKER_CLOSE, MARKER_OPEN};
use crate::test_support::{FakeDeps, test_chat};

const TYPED: &str = "Plan the week";

fn blocks() -> Vec<(&'static str, String)> {
    let bot = || TurnInstructions {
        bot_name: "Finch".into(),
        bot: "SECRET rule".into(),
        ..TurnInstructions::default()
    };
    let memory = || TurnContext {
        global_memory: Some("SECRET memory".into()),
        ..TurnContext::default()
    };
    let file = || FileReference {
        name: "brief.md".into(),
        text: "SECRET brief".into(),
    };
    let reference = TurnContext {
        file_reference: Some(file()),
        ..TurnContext::default()
    };
    let spoken = TurnContext {
        spoken: true,
        ..TurnContext::default()
    };
    let everything = TurnContext {
        file_reference: Some(file()),
        spoken: true,
        ..memory()
    };
    let folders = || Some(("/w/site".to_owned(), vec!["/w/SECRET".to_owned()]));
    let all = turn_preamble(Some(bot()), Some(&everything));
    [
        ("instructions", turn_preamble(Some(bot()), None)),
        ("context", turn_preamble(None, Some(&memory()))),
        ("reference", turn_preamble(None, Some(&reference))),
        ("spoken", turn_preamble(None, Some(&spoken))),
        ("folders", session_folders::after(None, folders())),
        ("every block", session_folders::after(all, folders())),
    ]
    .map(|(name, block)| (name, block.unwrap()))
    .into()
}

fn asked(text: &str) -> ChatMessage {
    serde_json::from_value(json!({"id":"q","chatId":"native","type":"user",
        "timestamp":"2026-12-23T00:00:00Z","content":[{"type":"text","text":text}]}))
    .unwrap()
}

fn texts(messages: &[ChatMessage]) -> Vec<&str> {
    let leaves = messages.iter().flat_map(|m| &m.content);
    leaves
        .filter_map(|block| match block {
            MessageContent::Leaf(LeafContent::Text { text, .. }) => Some(text.as_str()),
            _ => None,
        })
        .collect()
}

/// A chat with nothing in memory, whose transcript holds `history`.
fn cold(history: Vec<ChatMessage>) -> (Arc<FakeDeps>, ChatManager) {
    let mut chat = test_chat("c1");
    chat.vendor_session_id = Some("native".into());
    let deps = FakeDeps::with_chats(vec![chat]);
    *deps.adapters.history.lock_recover() = Some(history);
    let manager = ChatManager::new(deps.clone());
    (deps, manager)
}

#[tokio::test]
async fn a_reloaded_chat_reads_as_it_was_typed() {
    for (name, block) in blocks() {
        let hidden = if name == "spoken" { "spoke" } else { "SECRET" };
        assert!(block.contains(hidden), "{name}");
        let (_, manager) = cold(vec![asked(&prepend_instructions(&block, TYPED))]);
        let disk = manager.get_messages_from_disk("c1").await;
        assert_eq!(texts(&disk), [TYPED], "{name} from disk");
        assert_eq!(texts(&manager.get_messages("c1").await), [TYPED], "{name}");
        let received = manager.provider_received_input("c1", "sent", TYPED).await;
        assert!(received.unwrap(), "{name}: the sent text is recognised");
        let child = [asked(&prepend_instructions(&block, TYPED))];
        let shown = manager.prepare_child_history("c1", &child);
        assert!(!format!("{shown:?}").contains(hidden), "{name} sub-agent");
    }
}

#[test]
fn a_prompt_with_an_image_and_no_text_keeps_only_its_image() {
    for (name, block) in blocks() {
        let mut message = asked(&prepend_instructions(&block, ""));
        let image = json!({"type":"image","mediaType":"image/png","data":"AAAA"});
        message.content.push(serde_json::from_value(image).unwrap());
        let image = message.content[1].clone();
        assert_eq!(typed_history(vec![message])[0].content, [image], "{name}");
    }
}

#[test]
fn the_blocks_behind_a_handoff_marker_go_and_the_marker_stays() {
    let marker = format!("{MARKER_OPEN} segment=\"s\">\nEarlier.\n{MARKER_CLOSE}\n\n");
    for (name, block) in blocks() {
        let sent = format!("{marker}{}", prepend_instructions(&block, TYPED));
        let loaded = typed_history(vec![asked(&sent)]);
        assert_eq!(texts(&loaded), [format!("{marker}{TYPED}")], "{name}");
    }
}
