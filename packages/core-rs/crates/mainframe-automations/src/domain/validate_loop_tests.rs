//! What a loop's condition may read: it is evaluated after each pass, so the body counts.

use serde_json::{Value, json};

use super::validate;

fn messages(steps: Value) -> Vec<String> {
    let definition = serde_json::from_value(json!({"triggers": [], "steps": steps})).unwrap();
    let issues = validate(&definition).into_iter();
    issues.map(|issue| issue.message).collect()
}

#[test]
fn a_loop_condition_reads_its_own_body_and_nothing_deeper() {
    let agent = json!({"id": "agent", "kind": "ask_agent", "prompt": ["go"]});
    let until = |body: Value| {
        json!({
            "id": "poll", "kind": "loop", "mode": "until", "match": "all", "maxIterations": 3,
            "conditions": [{
                "token": {"stepId": "agent", "output": "result"}, "comparator": "is", "value": "ok"
            }],
            "steps": body
        })
    };
    let retried = json!({"id": "guard", "kind": "retry", "maxAttempts": 2, "steps": [agent]});

    assert_eq!(messages(json!([until(json!([agent]))])), [""; 0]);
    let hidden = "This step uses \"Result\" from \"Ask agent\", which comes later — move that step \
                  above this one.";
    assert_eq!(messages(json!([until(json!([retried]))])), [hidden]);
}
