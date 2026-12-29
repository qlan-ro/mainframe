use super::*;

fn asked(tool: &str, input: Value) -> ControlRequest {
    ControlRequest {
        request_id: "r1".into(),
        tool_name: tool.into(),
        tool_use_id: "t1".into(),
        input: serde_json::from_value(input).unwrap(),
        suggestions: vec![],
        decision_reason: None,
        options: None,
    }
}

#[test]
fn takes_what_the_agent_recommends_and_leaves_the_rest_to_it() {
    let request = asked(
        "AskUserQuestion",
        json!({ "questions": [
            { "question": "Which table?", "options": [
                { "label": "The old one" },
                { "label": "The new one (Recommended)", "description": "Reports work" },
            ] },
            { "id": "env", "question": "Where?", "multiSelect": true, "options": [
                { "label": "Staging (recommended)" }, { "label": "Production (Recommended)" }, { "label": "Preview" },
            ] },
            { "question": "Which name?", "options": [{ "label": "Orders" }] },
        ] }),
    );
    let (response, decided) = answer_alone(&request, 7).unwrap();
    assert_eq!(response.behavior, ControlBehavior::Allow);
    assert_eq!(
        response.updated_input.unwrap()["answers"],
        json!({
            "Which table?": "The new one (Recommended)",
            "env": ["Staging (recommended)", "Production (Recommended)"],
            "Which name?": NO_RECOMMENDATION,
        })
    );
    let answers: Vec<_> = decided.iter().map(|one| one.answers.join(" + ")).collect();
    assert_eq!(answers, ["The new one", "Staging + Production", ""]);
    assert_eq!(decided[0].options[1].label, "The new one");
}

#[test]
fn never_answers_a_permission_a_plan_a_form_or_a_secret() {
    let question = json!({ "question": "Go on?", "options": [{ "label": "Yes (Recommended)" }] });
    let mut secret = question.clone();
    secret["isSecret"] = json!(true);
    let mut form = question.clone();
    form["schema"] = json!({ "type": "boolean" });
    for (tool, input) in [
        ("Bash", json!({ "questions": [question] })),
        ("ExitPlanMode", json!({ "questions": [question] })),
        (
            "AskUserQuestion",
            json!({ "message": "Allow it?", "questions": [question] }),
        ),
        (
            "AskUserQuestion",
            json!({ "questions": [question, secret] }),
        ),
        ("AskUserQuestion", json!({ "questions": [form] })),
        ("AskUserQuestion", json!({ "questions": [] })),
    ] {
        assert!(
            !may_go_on_alone(&asked(tool, input.clone())),
            "{tool} {input}"
        );
    }
}
