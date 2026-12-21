use std::collections::HashMap;

use mainframe_types::adapter::{ControlBehavior, ControlRequest};
use serde_json::{Map, Value, json};

use super::*;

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

fn content(value: Value) -> Map<String, Value> {
    value.as_object().cloned().unwrap()
}

/// What the form or option answered: `(answers, saved selections)`, or the
/// deny that a skipped request is.
fn answered(request: &ControlRequest, form: Value) -> Option<(Value, Value)> {
    let questions = read(request).unwrap();
    let control = answer(request, &questions, &content(form)).unwrap();
    (control.behavior == ControlBehavior::Allow).then(|| {
        let input = control.updated_input.unwrap();
        (input["answers"].clone(), control.question_answers.unwrap())
    })
}

/// Claude's questions have no id: each answer goes under the question text,
/// a choice's label is its value, and "Other" rides its own field.
#[test]
fn form_content_becomes_the_answers_the_question_card_sends() {
    let request = asking(json!([
        {"question": "Which store?", "header": "Store",
         "options": [{"label": "Postgres"}, {"label": "SQLite"}]},
        {"question": "Which checks?", "multiSelect": true,
         "options": [{"label": "Lint"}, {"label": "Types"}]},
        {"question": "Anything else?", "options": [{"label": "No"}]},
    ]));
    let form = json!({
        "q0": "SQLite",
        "q1": ["Lint", "Types"], "q1_other": " e2e ",
        "q2_other": "Ship it",
    });
    let (answers, saved) = answered(&request, form).unwrap();
    assert_eq!(
        answers,
        json!({"Which store?": "SQLite", "Which checks?": ["Lint", "Types", "e2e"],
            "Anything else?": "Ship it"})
    );
    assert_eq!(
        saved,
        json!({
            "Which store?": {"options": ["SQLite"]},
            "Which checks?": {"options": ["Lint", "Types"], "other": "e2e"},
            "Anything else?": {"options": [], "other": "Ship it"},
        })
    );
    assert_eq!(answered(&request, json!({"q1": [], "q2_other": " "})), None);
}

/// Codex's ids name the fields and key the answers; a question that takes no
/// free text gets no "Other" field.
#[test]
fn provider_ids_name_the_fields_and_key_the_answers() {
    let request = asking(json!([
        {"id": "format", "question": "Format?", "isOther": false,
         "options": [{"label": "CSV"}, {"label": "JSON"}]},
        {"id": "format", "question": "Again?", "options": [{"label": "Yes"}]},
    ]));
    let questions = read(&request).unwrap();
    let fields: Vec<_> = questions
        .iter()
        .map(|q| (q.field.as_str(), q.other.as_deref()))
        .collect();
    assert_eq!(fields, vec![("format", None), ("q1", Some("q1_other"))]);
    let (answers, _) = answered(&request, json!({"format": "JSON", "q1": "Yes"})).unwrap();
    assert_eq!(
        answers,
        json!({"format": "Yes"}),
        "a shared id keys one answer"
    );
}

/// Two answers under one form field would overwrite each other.
#[test]
fn every_question_gets_form_fields_of_its_own() {
    let asked = |id: &str| json!({"id": id, "question": id, "options": [{"label": "Yes"}]});
    for ids in [
        ["q1", "q1", "q2"],
        ["store", "store_other", "store"],
        ["store_other", "store", "q1"],
    ] {
        let questions = read(&asking(ids.iter().copied().map(asked).collect())).unwrap();
        let fields: Vec<&str> = questions
            .iter()
            .flat_map(|q| [Some(q.field.as_str()), q.other.as_deref()])
            .flatten()
            .collect();
        let distinct: HashSet<&&str> = fields.iter().collect();
        assert_eq!(
            (fields.len(), distinct.len()),
            (6, 6),
            "{ids:?}: {fields:?}"
        );
    }
}

/// A provider's own schema and field names go out as given, and typed values
/// come back as the labels its adapter converts.
#[test]
fn a_provider_schema_round_trips_typed_values_through_labels() {
    let request = asking(json!([
        {"id": "ok", "question": "Proceed?", "schema": {"type": "boolean"}, "required": true,
         "options": [{"label": "Yes", "value": true}, {"label": "No", "value": false}]},
        {"id": "mode_other", "question": "How many?", "schema": {"type": "integer", "minimum": 1}},
        {"id": "mode", "question": "Mode?", "schema": {"type": "string", "oneOf": [
            {"const": "f", "title": "Fast"}]},
         "options": [{"label": "Fast", "value": "f"}]},
    ]));
    let questions = read(&request).unwrap();
    assert_eq!(
        questions[1].property(),
        json!({"type": "integer", "minimum": 1})
    );
    assert!(questions[0].required && questions.iter().all(|q| q.other.is_none()));
    let (answers, _) =
        answered(&request, json!({"ok": false, "mode_other": 3, "mode": "f"})).unwrap();
    assert_eq!(
        answers,
        json!({"ok": "No", "mode_other": "3", "mode": "Fast"})
    );
}

#[test]
fn content_outside_the_schema_is_refused() {
    let request = asking(json!([
        {"question": "Pick", "options": [{"label": "A"}, {"label": "B"}]},
    ]));
    let questions = read(&request).unwrap();
    for form in [
        json!({"q0": "C"}),
        json!({"q0": ["A"]}),
        json!({"q0": true}),
    ] {
        let refused = answer(&request, &questions, &content(form.clone()));
        assert!(
            matches!(refused, Err(GateAnswerError::InvalidContent(_))),
            "{form}"
        );
    }
}
