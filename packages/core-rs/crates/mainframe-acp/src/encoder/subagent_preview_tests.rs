use super::*;
use crate::encoder::turns::test_support::{agent, bash, message};
use serde_json::json;

#[test]
fn a_card_keeps_its_last_steps_and_says_when_it_held_more() {
    for (steps, kept, earlier) in [
        (5, vec!["tool:s2", "tool:s3", "tool:s4"], Some(&json!(true))),
        (3, vec!["tool:s0", "tool:s1", "tool:s2"], None),
    ] {
        let calls = (0..steps).map(|n| bash(&format!("s{n}"), "ls", false));
        let card = agent("p", calls.collect());
        let message = message("a1", "assistant", json!([card]), Value::Null);
        let mut items = crate::encoder::encode_container(&message, None);
        trim_subagent_steps(&mut items);
        let ids: Vec<_> = items.iter().skip(1).map(EncodedItem::id).collect();
        assert_eq!(ids, kept, "{steps} steps");
        let mark = items[0].namespace().unwrap().get("subagentEarlierSteps");
        assert_eq!(mark, earlier, "{steps} steps");
    }
}
