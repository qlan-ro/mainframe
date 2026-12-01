use std::collections::HashMap;

use mainframe_adapter_codex::history::convert_thread_items;
use mainframe_adapter_codex::item_types::ThreadItem;
use serde_json::{Value, json};

#[test]
#[expect(clippy::unwrap_used, reason = "Test fixtures and assertions")]
fn reopened_card_prefers_spawn_prompt_and_rejects_unverified_child_input() {
    for (spawn_prompt, expected) in [(Some("Spawn brief"), "Spawn brief"), (None, "")] {
        let parent: Vec<ThreadItem> = serde_json::from_value(json!([
            {"id":"spawn","type":"subAgentActivity","kind":"started","agentThreadId":"child"},
            {"id":"spawn","type":"collabAgentToolCall","tool":"spawnAgent","status":"completed",
             "receiverThreadIds":["child"],"prompt":spawn_prompt}
        ]))
        .unwrap();
        let child: Vec<ThreadItem> = serde_json::from_value(json!([
            {"id":"first","type":"userMessage","content":[{"type":"text","text":"First input"}]},
            {"id":"second","type":"userMessage","content":[{"type":"text","text":"Second input"}]}
        ]))
        .unwrap();
        let output = convert_thread_items(
            &parent,
            "parent",
            &HashMap::from([("child".into(), child)]),
            &HashMap::new(),
        );
        let blocks: Value = serde_json::to_value(&output[0].content).unwrap();
        assert_eq!(blocks[0]["input"]["prompt"], expected);
    }
}
