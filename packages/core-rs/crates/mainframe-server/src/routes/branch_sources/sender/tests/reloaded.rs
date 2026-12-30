//! A share of a chat whose turns carried private context, once the chat's
//! history comes from the provider's transcript rather than from memory.
use super::*;
use mainframe_types::session_folders;
use mainframe_types::turn_context::{TurnContext, turn_preamble};
use std::collections::HashMap;

const TYPED: &str = "Hello";
const SECRET: &str = "Prefers metric units";

/// `TYPED` as each block it can carry sends it to the provider.
fn sent() -> Vec<(&'static str, String)> {
    let context = |fields: Value| serde_json::from_value::<TurnContext>(fields).unwrap();
    let memory = context(json!({ "globalMemory": SECRET }));
    let file = context(json!({"fileReference": {"name": "a.md", "text": SECRET}}));
    let bot = || {
        Some(mainframe_types::project_bots::TurnInstructions {
            bot_name: "Finch".into(),
            personal: Some(SECRET.into()),
            ..Default::default()
        })
    };
    let folders = Some(("/w/site".to_owned(), vec![format!("/w/{SECRET}")]));
    [
        ("instructions", turn_preamble(bot(), None)),
        ("context", turn_preamble(None, Some(&memory))),
        ("file", turn_preamble(None, Some(&file))),
        ("folders", session_folders::after(None, folders)),
        (
            "instructions and context",
            turn_preamble(bot(), Some(&memory)),
        ),
    ]
    .map(|(name, block)| (name, format!("{}\n\n{TYPED}", block.unwrap())))
    .into()
}

async fn claude(text: &str) -> Vec<ChatMessage> {
    let dir = tempfile::tempdir().unwrap();
    let lines = [
        json!({"type":"user","uuid":"u","timestamp":"2026-12-23T00:00:00Z","sessionId":"s",
            "message":{"role":"user","content":[{"type":"text","text":text}]}}),
        json!({"type":"assistant","uuid":"a","timestamp":"2026-12-23T00:00:01Z","sessionId":"s",
            "message":{"id":"m","role":"assistant","content":[{"type":"text","text":"Hi"}]}}),
    ];
    let body = lines.map(|line| line.to_string()).join("\n");
    std::fs::write(dir.path().join("s.jsonl"), body).unwrap();
    let dir = dir.path().to_string_lossy();
    mainframe_adapter_claude::history::load_history_in_dir("s", &dir)
        .await
        .unwrap()
}

fn codex(text: &str) -> Vec<ChatMessage> {
    let items: Vec<mainframe_adapter_codex::item_types::ThreadItem> =
        serde_json::from_value(json!([
            {"id":"q","type":"userMessage","content":[{"type":"text","text":text}]},
            {"id":"a","type":"agentMessage","text":"Hi"}
        ]))
        .unwrap();
    let none = HashMap::new();
    mainframe_adapter_codex::history::convert_thread_items(&items, "s", &none, &HashMap::new())
}

#[tokio::test]
async fn a_reloaded_chat_shares_only_what_was_typed_and_keeps_its_live_share() {
    let live = Worker::start(reviewed()).await.anchor().await;
    for (block, text) in sent() {
        for (provider, loaded) in [("claude", claude(&text).await), ("codex", codex(&text))] {
            assert!(format!("{loaded:?}").contains(SECRET), "{provider} {block}");
            let w = Worker::start(loaded).await;
            let source = w.share("https://cloud.example", Some(&live)).await;
            let shown = inspect(&w.ctx, &source, &mut None, true).await;
            let Health::Live(Some(frame)) = shown else {
                panic!("{provider} {block}: the reload ended the share");
            };
            let sent = String::from_utf8(frame.bytes().unwrap()).unwrap();
            assert!(!sent.contains(SECRET), "{provider} {block}: {sent}");
        }
    }
}

#[tokio::test]
async fn a_restart_that_lost_a_tool_call_and_joined_two_texts_keeps_the_live_share() {
    let call = json!([{"type":"tool_use","id":"t","name":"Bash","input":{}}]);
    let call = serde_json::from_value(json!({"id":"t","chatId":"c","type":"assistant",
        "content":call,"timestamp":"now"}));
    let live = Worker::start(vec![
        said("q", "user", TYPED),
        said("a", "assistant", "Hi"),
        call.unwrap(),
        said("b", "assistant", "there"),
    ])
    .await;
    let anchor = live.anchor_of(4).await;
    let reloaded = vec![
        said("1", "user", TYPED),
        said("2", "assistant", "Hi\n\nthere"),
    ];
    let w = Worker::start(reloaded).await;
    let source = w.share("https://cloud.example", Some(&anchor)).await;
    let health = inspect(&w.ctx, &source, &mut None, true).await;
    assert!(matches!(health, Health::Live(Some(_))));
}

#[tokio::test]
async fn viewers_learn_that_the_history_changed_even_after_an_outage_and_a_restart() {
    let live = Worker::start(reviewed()).await.anchor().await;
    let rewound = vec![
        said("q", "user", "Bonjour"),
        said("a", "assistant", "Salut"),
    ];
    let w = Worker::start(rewound).await;
    let source = w.share("https://cloud.example", Some(&live)).await;
    let ended = inspect(&w.ctx, &source, &mut None, true).await;
    assert!(matches!(ended, Health::End(Ending::HistoryChanged)));

    let stub = Arc::new(Stub {
        outages: AtomicUsize::new(1),
        ..Default::default()
    });
    let cloud = cloud(Arc::clone(&stub)).await;
    let source = Arc::new(Source {
        endpoint: cloud.endpoint.clone(),
        ..source
    });
    let ctx = Arc::downgrade(&w.ctx);
    assert!(!finish(&ctx, &cloud, &source, Ending::HistoryChanged).await);
    serve(ctx, cloud, source, true).await;
    assert_eq!(stub.actions(), ["end history_changed"; 2]);
}
