use serde_json::json;

use super::*;

#[test]
fn a_childs_own_transcript_starts_after_its_handoff() {
    let meta = |payload| json!({ "type": "session_meta", "payload": payload }).to_string();
    let handoff = json!({ "type": "agent_message", "author": "/root", "recipient": "/root/child" });
    let handoff = json!({ "type": "response_item", "payload": handoff }).to_string();
    let plain = meta(json!({ "id": "t1", "session_id": "t1" }));
    let no_path =
        meta(json!({ "id": "child", "session_id": "parent", "forked_from_id": "parent" }));
    // Codex may drop `forked_from_id`; the ids still disagree.
    let fork = meta(json!({ "id": "child", "session_id": "parent", "agent_path": "/root/child" }));
    for (name, lines, expected) in [
        ("not a fork", [&plain, "leaked", &handoff], None),
        ("no agent path", [&no_path, "leaked", &handoff], None),
        ("no handoff", [&fork, "leaked", "leaked"], None),
        ("fork", [&fork, "leaked", &handoff], Some(3)),
    ] {
        assert_eq!(forked_child_start_line(&lines), expected, "{name}");
        let mut scan = ForkStartScan::default();
        let _ = lines.iter().try_for_each(|line| scan.push(line));
        assert_eq!(scan.start, expected, "streamed: {name}");
    }
}
