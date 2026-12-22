use std::collections::HashMap;

use mainframe_types::adapter::{ControlBehavior, ControlRequest};
use serde_json::{Value, json};

use super::*;
use crate::gate_questions::read;

fn asking(questions: Value) -> ControlRequest {
    ControlRequest {
        request_id: "req_1".into(),
        tool_name: "AskUserQuestion".into(),
        tool_use_id: "toolu_1".into(),
        input: HashMap::from([("questions".into(), questions)]),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    }
}

/// Without forms a lone question is answered by picking one of its choices;
/// anything else can only be skipped.
#[test]
fn a_client_without_forms_picks_a_choice_or_skips() {
    let lone = asking(json!([
        {"question": "Which?", "multiSelect": true, "options": [{"label": "A"}, {"label": "B"}]},
    ]));
    let several = asking(json!([{"question": "One?"}, {"question": "Two?"}]));
    let ids = |request: &ControlRequest| -> Vec<String> {
        fallback_options(&read(request).unwrap())
            .into_iter()
            .map(|option| option.option_id)
            .collect()
    };
    assert_eq!(ids(&lone), vec!["choice-0", "choice-1", "reject-once"]);
    assert_eq!(ids(&several), vec!["reject-once"]);

    let questions = read(&lone).unwrap();
    let options = fallback_options(&questions);
    let picked = option_answer(&lone, &questions, &options[1]).unwrap();
    assert_eq!(
        picked.updated_input.unwrap()["answers"],
        json!({"Which?": ["B"]})
    );
    let skipped = option_answer(&lone, &questions, &options[2]).unwrap();
    assert_eq!(skipped.behavior, ControlBehavior::Deny);
    assert!(describe(&read(&several).unwrap()).ends_with("answer in the chat."));
}
