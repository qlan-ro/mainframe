use serde_json::{Value, json};

use super::{collect_child_thread_ids, truncate_at_turn_cap};
use crate::types::{ThreadItem, ThreadReadTurn};

#[test]
fn a_known_turn_cap_drops_everything_after_it() {
    let turns: Vec<ThreadReadTurn> = ["t1", "t2", "t3"]
        .map(|id| json!({"id":id,"status":"completed","items":[]}))
        .map(|turn| serde_json::from_value(turn).unwrap())
        .into();
    for (cap, kept) in [(None, 3), (Some("t1"), 1), (Some("unknown"), 3)] {
        let capped = truncate_at_turn_cap(turns.clone(), cap, "thread-1");
        assert_eq!(capped, turns[..kept], "{cap:?}");
    }
}

#[test]
fn a_child_is_found_once_by_its_started_ping_or_its_parents_wait() {
    let started = |child: &str| json!({"id":"s1","type":"subAgentActivity","kind":"started","agentThreadId":child,"agentPath":"/root/child"});
    let collab = |tool: &str, child: &str| json!({"id":"w1","type":"collabAgentToolCall","tool":tool,"status":"completed","receiverThreadIds":[child]});
    let cases: [(&str, Vec<Value>, &[&str]); 4] = [
        ("started ping", vec![started("a")], &["a"]),
        ("wait", vec![collab("wait", "a")], &["a"]),
        ("both", vec![started("a"), collab("wait", "a")], &["a"]),
        ("another collab tool", vec![collab("spawnAgent", "a")], &[]),
    ];
    for (name, items, expected) in cases {
        let items: Vec<ThreadItem> = serde_json::from_value(Value::Array(items)).unwrap();
        assert_eq!(collect_child_thread_ids(&items), expected, "{name}");
    }
}
